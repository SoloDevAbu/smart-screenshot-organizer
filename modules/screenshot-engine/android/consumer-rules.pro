# These libraries create the classes below by name. Their own rules keep the class but not its
# constructor, which R8 then removes, so the app crashes when it starts or reads text.

# WorkManager (through Room)
-keep class * extends androidx.room.RoomDatabase { void <init>(); }

# ML Kit
-keep class * implements com.google.firebase.components.ComponentRegistrar { void <init>(); }
