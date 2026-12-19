# Android native overrides

This directory is the Android-owned overlay applied by `scripts/build-android.sh` after Capacitor sync.

- `app/src/main/java/app/tended/care/MainActivity.java` is the native Capacitor host.
- The host installs the Android splash screen and enables edge-to-edge rendering with readable system bars.
- The complete Tended product UI, branding, animations and feature flows are built from the web frontend as a read-only input. Android-specific changes must be committed here, not to the web repository.
- Capacitor Local Notifications and the Tended alarm tones are supplied by the frontend's existing Capacitor Android project and are packaged by the same build.

The overlay is copied into the temporary web checkout only during CI/local packaging; it does not modify or commit anything to the web repository.
