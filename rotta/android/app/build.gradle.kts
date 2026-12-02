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
val debugApiBaseUrl: String =
    providers.gradleProperty("rotta.debugApiBaseUrl").getOrElse("http://10.0.2.2:4390/")

// FCM only when the build is given the owner's Firebase project (android/SPEC inv. 35). These are the public
// client identifiers of the Android app, not secrets; google-services.json never enters the repo.
val firebase: Map<String, String> = listOf("appId", "apiKey", "projectId", "senderId")
    .associateWith { providers.gradleProperty("rotta.firebase.$it").getOrElse("").trim() }
val fcmEnabled: Boolean = firebase.values.all { it.isNotEmpty() }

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
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "API_BASE_URL", "\"$apiBaseUrl\"")
        // The built-in demo (demo/DemoBackend.kt) exists only in debug and demo builds, never for customers.
        buildConfigField("boolean", "DEMO_AVAILABLE", "false")
        for ((key, value) in firebase) {
            buildConfigField("String", "FIREBASE_${key.uppercase()}", "\"$value\"")
        }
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
            buildConfigField("boolean", "DEMO_AVAILABLE", "true")
            manifestPlaceholders["appLabel"] = "Rotta Demo"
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

// One of two small source sets gives push.PushChannels: Firebase Messaging, or nothing at all (no Google
// library in the app). The FCM manifest adds only the messaging service.
androidComponents {
    onVariants { variant ->
        variant.sources.java?.addStaticSourceDirectory(if (fcmEnabled) "src/fcm/java" else "src/nofcm/java")
        if (fcmEnabled) variant.sources.manifests.addStaticManifestFile("src/fcm/AndroidManifest.xml")
    }
}

dependencies {
    if (fcmEnabled) implementation(libs.firebase.messaging)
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
