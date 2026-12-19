package com.healthcompanion.android.data

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "reminders")
data class ReminderEntity(
    @PrimaryKey val id: Int,
    val medicineName: String,
    val doseLabel: String,
    val triggerAtMillis: Long,
    val enabled: Boolean = true
)
