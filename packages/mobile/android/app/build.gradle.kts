plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "app.spendid.spendid"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        resValues = true
    }

    defaultConfig {
        applicationId = "app.spendid"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    // Distribution variants: `google` may ship Google libraries (FCM), `foss` never does (F-Droid).
    flavorDimensions += "distribution"
    productFlavors {
        create("google") {
            dimension = "distribution"
            resValue("string", "app_name", "spendid")
        }
        create("foss") {
            dimension = "distribution"
            applicationIdSuffix = ".foss"
            resValue("string", "app_name", "spendid FOSS")
        }
    }

    buildTypes {
        release {
            // Release signing is configured with the release workflow; debug keys until then.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
