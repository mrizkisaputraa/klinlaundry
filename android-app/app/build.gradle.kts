import java.util.Properties
import org.gradle.api.tasks.Sync

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val supabaseConfig = Properties().apply {
    val configFile = rootProject.file("supabase.properties")
    if (configFile.exists()) configFile.inputStream().use { load(it) }
}

val webSupabaseConfig = rootProject.file("../js/supabase-config.js")
    .takeIf { it.exists() }
    ?.readText()
    .orEmpty()

fun readWebSupabaseConfig(name: String): String? =
    Regex("""(?:export\s+)?const\s+$name\s*=\s*['\"]([^'\"]+)['\"]""")
        .find(webSupabaseConfig)
        ?.groupValues
        ?.getOrNull(1)

val websiteAssets = layout.buildDirectory.dir("generated/website-assets")
val syncWebsiteAssets = tasks.register<Sync>("syncWebsiteAssets") {
    from(rootProject.file("../index.html"))
    from(rootProject.file("../reset-password.html"))
    from(rootProject.file("../manifest.webmanifest"))
    from(rootProject.file("../sw.js"))
    from(rootProject.file("../css")) { into("css") }
    from(rootProject.file("../js")) { into("js") }
    from(rootProject.file("../assets")) { into("assets") }
    into(websiteAssets)
}

fun String.toBuildConfigLiteral(): String = "\"" + replace("\\", "\\\\").replace("\"", "\\\"") + "\""

android {
    namespace = "id.klinlaundry.mobile"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    sourceSets.getByName("main").assets.srcDir(websiteAssets)

    defaultConfig {
        applicationId = "id.klinlaundry.mobile"
        minSdk = 26
        targetSdk = 35
        versionCode = 11
        versionName = "1.9.1"
        buildConfigField("String", "SUPABASE_URL", (readWebSupabaseConfig("SUPABASE_URL") ?: supabaseConfig.getProperty("SUPABASE_URL") ?: "https://pyrmohjcmvaujoyhelrl.supabase.co").toBuildConfigLiteral())
        buildConfigField("String", "SUPABASE_ANON_KEY", (readWebSupabaseConfig("SUPABASE_PUBLISHABLE_KEY") ?: supabaseConfig.getProperty("SUPABASE_ANON_KEY") ?: "").toBuildConfigLiteral())
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

tasks.named("preBuild").configure {
    dependsOn(syncWebsiteAssets)
}
