package com.healthcompanion.android.reminders

import android.content.Context
import com.healthcompanion.android.data.ReminderEntity

/** Persists before scheduling so reboot restoration has a durable source of truth. */
class ReminderPlan(context: Context) {
    private val repository = ReminderRepository(context)
    private val scheduler = ReminderScheduler(context)

    suspend fun schedule(id: Int, atMillis: Long, medicine: String, dose: String): Boolean {
        if (atMillis <= System.currentTimeMillis() || !scheduler.canScheduleExactAlarms()) return false
        repository.save(ReminderEntity(id, medicine, dose, atMillis, true))
        return scheduler.schedule(id, atMillis, medicine, dose)
    }

    suspend fun cancel(id: Int) {
        scheduler.cancel(id)
        repository.delete(id)
    }
}
