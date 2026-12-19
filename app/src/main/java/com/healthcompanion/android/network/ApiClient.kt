package com.healthcompanion.android.network

import com.healthcompanion.android.BuildConfig
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

object ApiClient {
    private fun client(sessions: SessionStore): OkHttpClient {
        val authHeader = Interceptor { chain ->
            val request = chain.request().newBuilder().apply {
                sessions.token()?.let { header("Authorization", "Bearer $it") }
            }.build()
            chain.proceed(request)
        }
        return OkHttpClient.Builder()
            // Do not log request/response bodies: they may contain personal health information.
            .addInterceptor(authHeader)
            .build()
    }

    private fun retrofit(sessions: SessionStore): Retrofit =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL.ensureTrailingSlash())
            .client(client(sessions))
            .addConverterFactory(GsonConverterFactory.create())
            .build()

    fun auth(sessions: SessionStore): AuthApi = retrofit(sessions).create(AuthApi::class.java)
    fun care(sessions: SessionStore): CareApi = retrofit(sessions).create(CareApi::class.java)

    private fun String.ensureTrailingSlash() = if (endsWith('/')) this else "$this/"
}
