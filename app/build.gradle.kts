plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val appVerCode = (project.findProperty("appVersionCode") as String?)?.toIntOrNull() ?: 10000
val appVerName = (project.findProperty("appVersionName") as String?) ?: "1.0.0"

android {
    namespace = "com.studiomogli.richmanaccounts"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.studiomogli.richmanaccounts"
        minSdk = 24
        targetSdk = 34
        versionCode = appVerCode
        versionName = appVerName
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (project.hasProperty("RELEASE_STORE_FILE")) {
            create("release") {
                storeFile = file(project.property("RELEASE_STORE_FILE") as String)
                storePassword = project.property("RELEASE_STORE_PASSWORD") as String
                keyAlias = project.property("RELEASE_KEY_ALIAS") as String
                keyPassword = project.property("RELEASE_KEY_PASSWORD") as String
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
