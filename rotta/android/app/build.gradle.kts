plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.room)
    alias(libs.plugins.roborazzi)
}

// The server address is fixed at build time and never comes from a QR code (android/SPEC inv. 1).
val apiBaseUrl: String =
    providers.gradleProperty("rotta.apiBaseUrl").getOrElse("https://rotta.carbonstealth.eu/")
// `.invalid` never resolves (RFC 6761): a demo build cannot talk to the real server.
val demoApiBaseUrl: String =
    providers.gradleProperty("rotta.demoApiBaseUrl").getOrElse("https://demo.invalid/")
val debugApiBaseUrl: String =
    providers.gradleProperty("rotta.debugApiBaseUrl").getOrElse("http://10.0.2.2:4390/")

android {
    namespace = "eu.carbonstealth.rotta"
    // Compose 1.13 needs API 37.1 to compile against; the app still targets 36 (Play requirement).
    compileSdk {
        version = release(37) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "eu.carbonstealth.rotta"
        minSdk = 26
        targetSdk = 36
        // Every APK for the master panel needs a higher versionCode: the server reads it from the file (SPEC inv. 64).
        versionCode = 12
        versionName = "0.2.10"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        // The built-in demo (demo/DemoBackend.kt) exists only in debug and demo builds, never for customers.
        buildConfigField("boolean", "DEMO_AVAILABLE", "false")
        // The APK from the master panel updates itself from our server (SPEC inv. 41); the Google Play build does not.
        buildConfigField("boolean", "SELF_UPDATE", "true")
        manifestPlaceholders["appLabel"] = "Rotta"
    }

    // Release signing comes from the environment only; the keystore never enters the repo (SECURITY.md).
    val releaseKeystore = providers.environmentVariable("ROTTA_KEYSTORE").orNull
    signingConfigs {
        if (releaseKeystore != null) {
            create("upload") {
                storeFile = file(releaseKeystore)
                storePassword = providers.environmentVariable("ROTTA_KEYSTORE_PASSWORD").orNull
                keyAlias = providers.environmentVariable("ROTTA_KEY_ALIAS").orNull
                keyPassword = providers.environmentVariable("ROTTA_KEY_PASSWORD").orNull
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            buildConfigField("String", "API_BASE_URL", "\"$debugApiBaseUrl\"")
            buildConfigField("boolean", "DEMO_AVAILABLE", "true")
            manifestPlaceholders["appLabel"] = "Rotta Debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (releaseKeystore != null) signingConfig = signingConfigs.getByName("upload")
        }
        // For showing the app: optimised like release, signed with the debug key so it installs by sideload,
        // installs next to the real app, and opens on „Prova la demo“.
        create("demo") {
            initWith(getByName("release"))
            applicationIdSuffix = ".demo"
            versionNameSuffix = "-demo"
            signingConfig = signingConfigs.getByName("debug")
            // The demo answers from the embedded backend and never needs the network: it must not reach production.
            buildConfigField("String", "API_BASE_URL", "\"$demoApiBaseUrl\"")
            buildConfigField("boolean", "DEMO_AVAILABLE", "true")
            manifestPlaceholders["appLabel"] = "Rotta Demo"
            matchingFallbacks += listOf("release")
        }
        // For Google Play (`./gradlew bundlePlay`): the release build without the in-app updater. Play alone updates
        // the apps it distributes, so REQUEST_INSTALL_PACKAGES and the install receiver leave the manifest
        // (src/play/AndroidManifest.xml) and the app never asks our server for an APK (android/SPEC inv. 41).
        create("play") {
            initWith(getByName("release"))
            buildConfigField("boolean", "SELF_UPDATE", "false")
            matchingFallbacks += listOf("release")
        }
    }

    // Only the five driver languages ship; library strings in other languages would make a mixed UI.
    androidResources {
        localeFilters += listOf("it", "bg", "en", "ro", "b+es+419")
    }

    // The driver picks the language inside the app (and notifications follow it), so a bundle must carry all five.
    bundle {
        language {
            enableSplit = false
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all {
                it.systemProperty("robolectric.graphicsMode", "NATIVE")
                // Hardware rendering lets screenshots show RenderEffect blur and shadows (Roborazzi).
                it.systemProperty("robolectric.pixelCopyRenderMode", "hardware")
                // LiveServerTest: the real client against a running server with `npm run demo:seed` data.
                it.systemProperty("rotta.live.url", providers.gradleProperty("rotta.liveUrl").getOrElse(""))
                it.systemProperty("rotta.live.code", providers.gradleProperty("rotta.liveCode").getOrElse(""))
                it.systemProperty("rotta.live.email", providers.gradleProperty("rotta.liveEmail").getOrElse(""))
                it.systemProperty("rotta.live.password", providers.gradleProperty("rotta.livePassword").getOrElse(""))
            }
        }
    }

    lint {
        abortOnError = true
        warningsAsErrors = true
        checkReleaseBuilds = true
        // Version freshness is checked by hand against the repositories (see libs.versions.toml). Target 36 is the
        // Google Play requirement; 37 comes after testing the Android 17 behaviour changes on devices.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "/META-INF/versions/9/OSGI-INF/MANIFEST.MF")
    }
}

kotlin {
    compilerOptions {
        allWarningsAsErrors = true
    }
}

room {
    schemaDirectory("$projectDir/schemas")
}


dependencies {
    // Firebase starts only with the details the server sends after sign-in (android/SPEC inv. 35); until then the
    // library is in the APK but never talks to Google.
    implementation(libs.firebase.messaging)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.exifinterface)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.service)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.androidx.work.runtime)

    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.graphics)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)
    debugImplementation(libs.compose.ui.test.manifest)
    implementation(libs.haze)
    implementation(libs.haze.blur)

    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)

    implementation(libs.play.services.location)
    implementation(libs.play.services.code.scanner)
    implementation(libs.play.services.doc.scanner)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.robolectric)
    testImplementation(libs.androidx.test.core)
    testImplementation(libs.androidx.test.junit)
    testImplementation(libs.androidx.room.testing)
    testImplementation(libs.androidx.work.testing)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test.junit4)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
}
