package com.healthcompanion.android.network

import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

data class PatientDto(
    val id: String,
    val name: String,
    val dob: String? = null,
    val conditions: List<String> = emptyList()
)

data class MedicineDto(
    val id: String,
    val patientId: String,
    val patientName: String,
    val name: String,
    val strength: String,
    val form: String,
    val times: List<String> = emptyList(),
    val startDate: String,
    val endedOn: String? = null,
    val pauseStartDate: String? = null,
    val pauseEndDate: String? = null
)

data class DoseDto(
    val id: String,
    val medicineId: String,
    val patientId: String,
    val patientName: String,
    val medName: String,
    val strength: String,
    val form: String,
    val time: String,
    val status: String,
    val date: String? = null,
    val isVirtual: Boolean = false
)

interface CareApi {
    @GET("patient/all")
    suspend fun patients(): List<PatientDto>

    @GET("medicines")
    suspend fun medicines(@Query("patientId") patientId: String): List<MedicineDto>

    @GET("doses")
    suspend fun doses(
        @Query("date") date: String,
        @Query("patientId") patientId: String
    ): List<DoseDto>

    @POST("doses/{id}/taken")
    suspend fun markTaken(@Path("id") doseId: String): DoseDto

    @POST("doses/{id}/skip")
    suspend fun skip(@Path("id") doseId: String): DoseDto

    @POST("doses/{id}/undo")
    suspend fun undo(@Path("id") doseId: String): DoseDto
}
