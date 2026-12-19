package com.healthcompanion.android.network

class CareRepository(private val api: CareApi) {
    suspend fun patients() = api.patients()
    suspend fun medicines(patientId: String) = api.medicines(patientId)
    suspend fun doses(date: String, patientId: String) = api.doses(date, patientId)
    suspend fun markTaken(doseId: String) = api.markTaken(doseId)
    suspend fun skip(doseId: String) = api.skip(doseId)
    suspend fun undo(doseId: String) = api.undo(doseId)
}
