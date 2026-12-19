package com.healthcompanion.android.network

import android.content.Context
import com.healthcompanion.android.BuildConfig
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

object ApiClient {
    fun auth(context: Context, sessions: SessionStore): AuthApi {
        val authHeader = Interceptor { chain ->
            val request = chain.request().newBuilder().apply {
                sessions.token()?.let { header("Authorization", "Bearer $it") }
            }.build()
            chain.proceed(request)
        }
        val logging = HttpLoggingInterceptor().apply {
            // Never log headers or bodies: API payloads contain personal health information.
            level = HttpLoggingInterceptor.Level.NONE
        }
        val client = OkHttpClient.Builder()
            .addInterceptor(authHeader)
            .addInterceptor(logging)
            .build()

        return Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL.ensureTrailingSlash())
            .client(client)
            .addConverterFactory(GsonConverterFactory.create())
            .build()
            .create(AuthApi::class.java)
    }

    private fun String.ensureTrailingSlash() = if (endsWith('/')) this else "$this/"
}
