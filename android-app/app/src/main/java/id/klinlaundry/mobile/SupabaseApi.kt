package id.klinlaundry.mobile

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class AppProfile(
    val id: String,
    val fullName: String,
    val phone: String,
    val role: String,
    val customerId: String? = null
)

data class OrderPhotoPreview(
    val caption: String,
    val bitmap: Bitmap
)

class SupabaseApi(context: Context) {
    private val appContext = context.applicationContext
    private val baseUrl = BuildConfig.SUPABASE_URL.trimEnd('/')
    private val apiKey = BuildConfig.SUPABASE_ANON_KEY.trim()
    private var session = SessionVault.read(appContext)

    fun isConfigured(): Boolean = baseUrl.startsWith("https://") && apiKey.isNotBlank() && !apiKey.startsWith("PASTE_")
    fun hasSession(): Boolean = session?.optString("access_token").orEmpty().isNotBlank()
    fun sessionUserId(): String = session?.optJSONObject("user")?.optString("id").orEmpty()

    fun requestPhoneOtp(rawPhone: String, fullName: String) {
        val phone = normalizePhone(rawPhone)
        val metadata = JSONObject().put("full_name", fullName.trim().ifBlank { "Pelanggan" })
        call("/auth/v1/otp", "POST", JSONObject().put("phone", phone).put("create_user", true).put("data", metadata), auth = false)
    }

    fun verifyPhoneOtp(rawPhone: String, token: String) {
        val phone = normalizePhone(rawPhone)
        val result = call(
            "/auth/v1/verify",
            "POST",
            JSONObject().put("phone", phone).put("token", token.trim()).put("type", "sms"),
            auth = false
        )
        saveSession(JSONObject(result))
    }

    fun signInWithPassword(email: String, password: String) {
        val result = call(
            "/auth/v1/token?grant_type=password",
            "POST",
            JSONObject().put("email", email.trim()).put("password", password),
            auth = false
        )
        saveSession(JSONObject(result))
    }

    fun loadProfile(): AppProfile {
        val id = sessionUserId()
        if (id.isBlank()) throw IllegalStateException("Sesi masuk tidak ditemukan. Silakan masuk kembali.")
        val rows = JSONArray(call("/rest/v1/profiles?select=id,full_name,phone,role,is_active&id=eq.${q(id)}&limit=1"))
        if (rows.length() == 0) throw IllegalStateException("Profil belum tersedia. Pastikan trigger handle_new_user sudah dipasang.")
        val row = rows.getJSONObject(0)
        if (!row.optBoolean("is_active", false)) throw IllegalStateException("Akun ini sedang dinonaktifkan. Hubungi pengelola laundry.")
        val customerRows = JSONArray(call("/rest/v1/customers?select=id,full_name&profile_id=eq.${q(id)}&limit=1"))
        val customerId = if (customerRows.length() > 0) customerRows.getJSONObject(0).optString("id") else null
        val customerName = if (customerRows.length() > 0) customerRows.getJSONObject(0).optString("full_name") else ""
        return AppProfile(
            id = row.getString("id"),
            fullName = customerName.ifBlank { row.optString("full_name", "Pengguna KlinLaundry") },
            phone = row.optString("phone", ""),
            role = row.optString("role", "customer"),
            customerId = customerId
        )
    }

    fun loadOrders(): JSONArray {
        val select = "*,customers(full_name,phone),order_items(qty,unit_price,subtotal,services(name,unit)),order_status_history(status,note,created_at),payments(method,amount,state)"
        return JSONArray(call("/rest/v1/orders?select=${q(select)}&order=created_at.desc&limit=100"))
    }

    fun loadOwnerDashboardSummary(): JSONObject {
        val rows = JSONArray(call("/rest/v1/rpc/report_owner_dashboard", "POST", JSONObject()))
        if (rows.length() == 0) throw IllegalStateException("Ringkasan pemilik tidak tersedia.")
        return rows.getJSONObject(0)
    }

    fun loadServices(): JSONArray {
        return JSONArray(call("/rest/v1/services?select=id,name,description,unit,price,express_surcharge_pct,est_hours,is_active&order=name"))
    }

    fun loadCustomers(): JSONArray {
        return JSONArray(call("/rest/v1/customers?select=id,full_name,phone&order=full_name&limit=500"))
    }

    fun loadNotifications(): JSONArray {
        return JSONArray(call("/rest/v1/notifications?select=id,title,body,is_read,created_at&order=created_at.desc&limit=50"))
    }

    fun trackGuestOrder(code: String, phoneLast4: String): JSONObject {
        val cleanCode = code.trim()
        val cleanLast4 = phoneLast4.trim()
        if (cleanCode.isBlank()) throw IllegalArgumentException("Masukkan kode lacak atau nomor nota.")
        if (cleanLast4.isNotBlank() && !cleanLast4.matches(Regex("\\d{4}"))) {
            throw IllegalArgumentException("Empat digit terakhir nomor HP harus berisi 4 angka.")
        }
        return JSONObject(
            call(
                "/functions/v1/track-order",
                "POST",
                JSONObject().put("code", cleanCode).put("phoneLast4", cleanLast4),
                auth = false
            )
        )
    }

    fun loadOrderPhotoPreviews(orderId: String): List<OrderPhotoPreview> {
        val encodedOrderId = q(orderId).replace("+", "%20")
        val rows = JSONArray(
            call("/rest/v1/order_photos?select=path,caption&order_id=eq.$encodedOrderId&order=created_at.desc&limit=5")
        )
        return (0 until rows.length()).map { index ->
            val row = rows.getJSONObject(index)
            val path = row.optString("path")
            if (path.isBlank()) throw IllegalStateException("Lokasi foto pesanan tidak valid.")
            val encodedPath = path.split('/').joinToString("/") { q(it).replace("+", "%20") }
            val signed = JSONObject(
                call(
                    "/storage/v1/object/sign/order-photos/$encodedPath",
                    "POST",
                    JSONObject().put("expiresIn", 3600)
                )
            ).optString("signedURL")
            if (signed.isBlank()) throw IllegalStateException("Tautan foto pesanan tidak dapat dibuat.")
            val imageUrl = if (signed.startsWith("https://")) {
                signed
            } else {
                val signedPath = signed.trimStart('/')
                val storagePath = if (signedPath.startsWith("storage/v1/")) signedPath else "storage/v1/$signedPath"
                "$baseUrl/$storagePath"
            }
            val connection = (URL(imageUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout = 20_000
                setRequestProperty("Accept", "image/*")
            }
            try {
                val status = connection.responseCode
                if (status !in 200..299) throw IllegalStateException("Foto pesanan tidak dapat diunduh ($status).")
                val bytes = connection.inputStream.use { input ->
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(8 * 1024)
                    var total = 0
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > 5 * 1024 * 1024) throw IllegalStateException("Ukuran foto pesanan melebihi batas 5 MB.")
                        output.write(buffer, 0, count)
                    }
                    output.toByteArray()
                }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                val options = BitmapFactory.Options().apply {
                    var sample = 1
                    while (bounds.outWidth / sample > 1200 || bounds.outHeight / sample > 1200) sample *= 2
                    inSampleSize = sample
                }
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
                    ?: throw IllegalStateException("Format foto pesanan tidak dapat dibaca.")
                OrderPhotoPreview(row.optString("caption"), bitmap)
            } finally {
                connection.disconnect()
            }
        }
    }

    fun markNotificationRead(notificationId: String) {
        call("/rest/v1/notifications?id=eq.${q(notificationId)}", "PATCH", JSONObject().put("is_read", true))
    }

    fun createOrder(
        customerId: String?,
        customerName: String,
        customerPhone: String,
        items: List<Pair<String, Double>>,
        isExpress: Boolean,
        discount: Double,
        paidAmount: Double,
        paymentMethod: String,
        notes: String
    ): JSONObject {
        val rpcBody = JSONObject()
            .put("p_customer_id", customerId ?: JSONObject.NULL)
            .put("p_customer_name", if (customerName.isBlank()) JSONObject.NULL else customerName.trim())
            .put("p_customer_phone", if (customerPhone.isBlank()) JSONObject.NULL else customerPhone.trim())
            .put("p_items", JSONArray().apply {
                items.forEach { (serviceId, quantity) ->
                    put(JSONObject().put("service_id", serviceId).put("qty", quantity))
                }
            })
            .put("p_is_express", isExpress)
            .put("p_discount", discount.coerceAtLeast(0.0))
            .put("p_paid_amount", paidAmount.coerceAtLeast(0.0))
            .put("p_payment_method", paymentMethod)
            .put("p_notes", if (notes.isBlank()) JSONObject.NULL else notes.trim())
        val created = JSONObject(call("/rest/v1/rpc/create_laundry_order_multi", "POST", rpcBody))
        val orderId = created.getString("order_id")
        return loadOrder(orderId)
    }

    fun uploadOrderPhoto(orderId: String, uri: Uri, caption: String) {
        val mimeType = appContext.contentResolver.getType(uri).orEmpty()
        val extension = when (mimeType) {
            "image/jpeg" -> "jpg"
            "image/png" -> "png"
            "image/webp" -> "webp"
            else -> throw IllegalArgumentException("Pilih foto JPEG, PNG, atau WebP.")
        }
        val bytes = appContext.contentResolver.openInputStream(uri)?.use { input ->
            val output = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(8 * 1024)
            var total = 0
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > 5 * 1024 * 1024) throw IllegalArgumentException("Ukuran foto maksimal 5 MB.")
                output.write(buffer, 0, read)
            }
            output.toByteArray()
        } ?: throw IllegalArgumentException("Foto tidak dapat dibaca dari perangkat.")
        if (bytes.isEmpty()) throw IllegalArgumentException("Foto kosong.")

        val path = "$orderId/${UUID.randomUUID()}.$extension"
        storageUpload(path, mimeType, bytes)
        try {
            call(
                "/rest/v1/order_photos",
                "POST",
                JSONObject()
                    .put("order_id", orderId)
                    .put("path", path)
                    .put("caption", caption.trim().take(250).let { if (it.isBlank()) JSONObject.NULL else it })
            )
        } catch (error: Exception) {
            runCatching {
                call("/storage/v1/object/order-photos", "DELETE", JSONObject().put("prefixes", JSONArray().put(path)))
            }
            throw error
        }
    }

    private fun storageUpload(path: String, mimeType: String, bytes: ByteArray, retryAuth: Boolean = true) {
        val encodedPath = path.split('/').joinToString("/") { q(it).replace("+", "%20") }
        val connection = (URL("$baseUrl/storage/v1/object/order-photos/$encodedPath").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 30_000
            doOutput = true
            setRequestProperty("apikey", apiKey)
            session?.optString("access_token")?.takeIf { it.isNotBlank() }?.let { setRequestProperty("Authorization", "Bearer $it") }
            setRequestProperty("Content-Type", mimeType)
            setRequestProperty("x-upsert", "false")
            setRequestProperty("Accept", "application/json")
        }
        try {
            connection.outputStream.use { it.write(bytes) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status == 401 && retryAuth && refreshSession()) {
                return storageUpload(path, mimeType, bytes, retryAuth = false)
            }
            if (status !in 200..299) throw IllegalStateException(parseError(response, status))
        } finally {
            connection.disconnect()
        }
    }

    fun loadOrder(orderId: String): JSONObject {
        val select = "*,customers(full_name,phone),order_items(qty,unit_price,subtotal,services(name,unit)),order_status_history(status,note,created_at),payments(method,amount,state)"
        val rows = JSONArray(call("/rest/v1/orders?select=${q(select)}&id=eq.${q(orderId)}&limit=1"))
        if (rows.length() == 0) throw IllegalStateException("Nota tidak ditemukan setelah disimpan.")
        return rows.getJSONObject(0)
    }

    fun advanceOrder(orderId: String) {
        call("/rest/v1/rpc/advance_order_status", "POST", JSONObject().put("p_order", orderId))
    }

    fun recordPayment(orderId: String, amount: Double, method: String) {
        val body = JSONObject()
            .put("p_order", orderId)
            .put("p_amount", amount)
            .put("p_method", method)
        call("/rest/v1/rpc/record_order_payment", "POST", body)
    }

    fun rollbackOrder(orderId: String, status: String, reason: String) {
        val body = JSONObject()
            .put("p_order", orderId)
            .put("p_status", status)
            .put("p_note", reason.trim())
        call("/rest/v1/rpc/rollback_order_status", "POST", body)
    }

    fun addService(name: String, unit: String, price: Double, expressSurchargePct: Double, estHours: Int) {
        val body = JSONObject()
            .put("name", name.trim())
            .put("unit", unit)
            .put("price", price)
            .put("express_surcharge_pct", expressSurchargePct)
            .put("est_hours", estHours.coerceAtLeast(1))
            .put("is_active", true)
        call("/rest/v1/services", "POST", body, prefer = "return=minimal")
    }

    fun toggleService(id: String, active: Boolean) {
        val body = JSONObject().put("p_service", id).put("p_active", active)
        call("/rest/v1/rpc/set_service_active", "POST", body)
    }

    fun signOut() {
        try {
            if (hasSession()) call("/auth/v1/logout", "POST", auth = true)
        } catch (_: Exception) {
            // Local sign-out must still complete if the device is offline.
        } finally {
            session = null
            SessionVault.clear(appContext)
        }
    }

    fun clearLocalSession() {
        session = null
        SessionVault.clear(appContext)
    }

    private fun saveSession(value: JSONObject) {
        if (value.optString("access_token").isBlank()) throw IllegalStateException("Supabase tidak mengembalikan access token.")
        session = value
        SessionVault.write(appContext, value)
    }

    private fun refreshSession(): Boolean {
        val refreshToken = session?.optString("refresh_token").orEmpty()
        if (refreshToken.isBlank()) return false
        return try {
            val result = call(
                "/auth/v1/token?grant_type=refresh_token",
                "POST",
                JSONObject().put("refresh_token", refreshToken),
                auth = false,
                retryAuth = false
            )
            saveSession(JSONObject(result))
            true
        } catch (_: Exception) {
            session = null
            SessionVault.clear(appContext)
            false
        }
    }

    private fun call(
        path: String,
        method: String = "GET",
        body: Any? = null,
        auth: Boolean = true,
        prefer: String? = null,
        retryAuth: Boolean = true
    ): String {
        if (!isConfigured()) throw IllegalStateException("Tambahkan SUPABASE_ANON_KEY ke android-app/supabase.properties terlebih dahulu.")
        val connection = (URL(baseUrl + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 20_000
            setRequestProperty("apikey", apiKey)
            val accessToken = if (auth) session?.optString("access_token").orEmpty() else ""
            if (accessToken.isNotBlank()) setRequestProperty("Authorization", "Bearer $accessToken")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Accept-Profile", "public")
            setRequestProperty("Content-Profile", "public")
            prefer?.let { setRequestProperty("Prefer", it) }
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
        }

        try {
            if (body != null) {
                val bytes = when (body) {
                    is JSONObject, is JSONArray -> body.toString().toByteArray(StandardCharsets.UTF_8)
                    else -> body.toString().toByteArray(StandardCharsets.UTF_8)
                }
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (status == 401 && retryAuth && auth && refreshSession()) {
                return call(path, method, body, auth, prefer, retryAuth = false)
            }
            if (status !in 200..299) throw IllegalStateException(parseError(response, status))
            return response
        } finally {
            connection.disconnect()
        }
    }

    private fun parseError(body: String, status: Int): String {
        return try {
            val json = JSONObject(body)
            json.optString("msg").ifBlank {
                json.optString("message").ifBlank {
                    json.optString("error_description").ifBlank { json.optString("error").ifBlank { "Permintaan gagal ($status)." } }
                }
            }
        } catch (_: Exception) {
            "Permintaan ke Supabase gagal ($status). ${body.take(180)}"
        }
    }

    private fun normalizePhone(raw: String): String {
        val digits = raw.trim().replace(Regex("[^0-9+]"), "")
        return when {
            digits.startsWith("+62") -> digits
            digits.startsWith("62") -> "+$digits"
            digits.startsWith("0") -> "+62${digits.drop(1)}"
            else -> "+62$digits"
        }
    }

    private fun q(value: String): String = URLEncoder.encode(value, StandardCharsets.UTF_8.name())
}

private object SessionVault {
    private const val alias = "klinlaundry_supabase_session_key"
    private const val prefName = "klinlaundry_private_session"
    private const val prefKey = "encrypted_session"

    fun write(context: Context, session: JSONObject) {
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, getKey())
            val encrypted = cipher.doFinal(session.toString().toByteArray(StandardCharsets.UTF_8))
            val payload = cipher.iv + encrypted
            val encoded = Base64.encodeToString(payload, Base64.NO_WRAP)
            context.getSharedPreferences(prefName, Context.MODE_PRIVATE).edit().putString(prefKey, encoded).apply()
        } catch (_: Exception) {
            clear(context)
        }
    }

    fun read(context: Context): JSONObject? {
        return try {
            val encoded = context.getSharedPreferences(prefName, Context.MODE_PRIVATE).getString(prefKey, null) ?: return null
            val payload = Base64.decode(encoded, Base64.NO_WRAP)
            val ivSize = 12
            if (payload.size <= ivSize) return null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getKey(), GCMParameterSpec(128, payload.copyOfRange(0, ivSize)))
            JSONObject(String(cipher.doFinal(payload.copyOfRange(ivSize, payload.size)), StandardCharsets.UTF_8))
        } catch (_: Exception) {
            clear(context)
            null
        }
    }

    fun clear(context: Context) {
        context.getSharedPreferences(prefName, Context.MODE_PRIVATE).edit().remove(prefKey).apply()
    }

    private fun getKey(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }
}
