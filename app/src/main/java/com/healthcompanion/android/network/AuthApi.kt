package com.healthcompanion.android.network

import retrofit2.http.Body
import retrofit2.http.POST

data class LoginRequest(val email: String, val password: String)
data class UserDto(
    val id: String,
    val email: String,
    val displayName: String,
    val timeZoneId: String = "Asia/Kolkata",
    val phone: String = "",
    val isLinkedPatient: Boolean = false,
    val linkedPatientIds: List<String>? = null,
    val canMarkOwnDoses: Boolean = false
)
data class AuthResponse(val user: UserDto, val token: String)

interface AuthApi {
    @POST("auth/login")
    suspend fun login(@Body request: LoginRequest): AuthResponse
}
