# kotlinx.serialization keeps its generated serializers via its own consumer rules.
# Strip any stray debug logging in release (android/SPEC inv. 28 forbids Log in source anyway).
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
