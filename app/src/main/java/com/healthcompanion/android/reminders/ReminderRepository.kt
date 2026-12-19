package com.healthcompanion.android.reminders

import android.content.Context
import com.healthcompanion.android.data.HealthDatabase
import com.healthcompanion.android.data.ReminderEntity

class ReminderRepository(context: Context) {
    private val dao = HealthDatabase.get(context).reminderDao()
    suspend fun save(reminder: ReminderEntity) = dao.upsert(reminder)
    suspend fun future(now: Long = System.currentTimeMillis()) = dao.future(now)
    suspend fun find(id: Int) = dao.find(id)
    suspend fun delete(id: Int) = dao.delete(id)
}
