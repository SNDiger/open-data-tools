import org.jetbrains.intellij.platform.gradle.IntelliJPlatformType
import org.jetbrains.intellij.platform.gradle.TestFrameworkType

plugins {
    java
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

group = "io.github.sndiger"
version = providers.gradleProperty("pluginVersion").get()

java {
    toolchain { languageVersion = JavaLanguageVersion.of(21) }
}

repositories {
    intellijPlatform { defaultRepositories() }
    mavenCentral {
        // IDE archives never live here; asking for them only burns the request limit.
        content { excludeGroupByRegex("idea|com\\.jetbrains\\.intellij\\..*|bundled.*|localIde") }
    }
}

dependencies {
    intellijPlatform {
        intellijIdeaCommunity("2024.2.5")
        testFramework(TestFrameworkType.Platform)
        pluginVerifier()
    }
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.opentest4j:opentest4j:1.3.0")
}

intellijPlatform {
    buildSearchableOptions = false
    pluginConfiguration {
        ideaVersion {
            sinceBuild = "242"
            untilBuild = provider { null }
        }
    }
    pluginVerification {
        // Oldest and newest supported release. "recommended()" fetches eight IDEs, over 40 GB unpacked.
        ides {
            create(IntelliJPlatformType.IntellijIdeaCommunity, "2024.2.5")
            create(IntelliJPlatformType.IntellijIdea, "2026.3.2")
        }
    }
    publishing {
        token = providers.gradleProperty("intellijPlatformPublishingToken")
    }
}

tasks.test {
    systemProperty("panel.png", layout.buildDirectory.file("panel.png").get().asFile.path)
    testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL; showStandardStreams = false }
}
