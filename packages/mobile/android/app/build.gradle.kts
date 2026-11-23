plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Release signing values: each one is read from a Gradle property (`-P`, `~/.gradle/gradle.properties`), then from
// an environment variable. A release build fails when one is missing; debug builds use the debug key and need none.
val releaseSigningSources = mapOf(
    "spendid.release.storeFile" to "SPENDID_RELEASE_STORE_FILE",
    "spendid.release.storePassword" to "SPENDID_RELEASE_STORE_PASSWORD",
    "spendid.release.keyAlias" to "SPENDID_RELEASE_KEY_ALIAS",
    "spendid.release.keyPassword" to "SPENDID_RELEASE_KEY_PASSWORD",
)
val releaseSigning = releaseSigningSources.mapValues { (property, variable) ->
    providers.gradleProperty(property).orElse(providers.environmentVariable(variable))
}
val missingReleaseSigning = releaseSigningSources.filterKeys { !releaseSigning.getValue(it).isPresent }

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

    signingConfigs {
        if (missingReleaseSigning.isEmpty()) {
            create("release") {
                storeFile = file(releaseSigning.getValue("spendid.release.storeFile").get())
                storePassword = releaseSigning.getValue("spendid.release.storePassword").get()
                keyAlias = releaseSigning.getValue("spendid.release.keyAlias").get()
                keyPassword = releaseSigning.getValue("spendid.release.keyPassword").get()
            }
        }
    }

    buildTypes {
        release {
            // Never the debug key: without a release configuration, checkReleaseSigning stops the build.
            signingConfig = signingConfigs.findByName("release")
        }
    }
}

val checkReleaseSigning = tasks.register("checkReleaseSigning") {
    description = "Fails when a value of the release signing configuration is missing."
    val missing = missingReleaseSigning.map { (property, variable) -> "$property (or $variable)" }
    doLast {
        if (missing.isNotEmpty()) {
            throw GradleException(
                "The release signing configuration is incomplete. Set ${missing.joinToString(", ")}.",
            )
        }
    }
}

tasks.matching { it.name.startsWith("pre") && it.name.endsWith("ReleaseBuild") }.configureEach {
    dependsOn(checkReleaseSigning)
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
