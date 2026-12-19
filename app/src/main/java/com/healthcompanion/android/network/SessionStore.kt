package com.healthcompanion.android.network

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

class SessionStore(context: Context) {
    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()
    private val preferences = EncryptedSharedPreferences.create(
        context,
        "health_companion_session",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun save(token: String) { preferences.edit().putString(KEY_TOKEN, token).apply() }
    fun token(): String? = preferences.getString(KEY_TOKEN, null)
    fun clear() { preferences.edit().remove(KEY_TOKEN).apply() }

    companion object { private const val KEY_TOKEN = "access_token" }
}
