package com.healthcompanion.android.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra(ReminderScheduler.EXTRA_ID, 0)
        val medicine = intent.getStringExtra(ReminderScheduler.EXTRA_MEDICINE).orEmpty()
        val dose = intent.getStringExtra(ReminderScheduler.EXTRA_DOSE).orEmpty()
        if (id != 0 && medicine.isNotBlank()) {
            ReminderNotifications.show(context, id, medicine, dose)
        }
    }
}
