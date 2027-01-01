plugins {
    java
    id("io.quarkus") version "4.0.2.1"
}

dependencies {
    implementation(enforcedPlatform("io.quarkus.platform:quarkus-bom:4.0.2.1"))
    implementation("io.quarkus:quarkus-rest-jackson")

    implementation(project(":domain:kernel"))
    implementation(project(":domain:contract"))
    implementation(project(":domain:core"))
    implementation(project(":application:rest:contract"))

    testImplementation("io.quarkus:quarkus-junit5")
    testImplementation("io.rest-assured:rest-assured")
}
