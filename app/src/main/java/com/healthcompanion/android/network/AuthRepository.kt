package com.healthcompanion.android.network

class AuthRepository(
    private val api: AuthApi,
    private val sessions: SessionStore
) {
    suspend fun login(email: String, password: String): UserDto {
        val response = api.login(LoginRequest(email.trim(), password))
        require(response.token.isNotBlank()) { "The server returned an empty session token." }
        sessions.save(response.token)
        return response.user
    }

    fun signOut() = sessions.clear()
}
