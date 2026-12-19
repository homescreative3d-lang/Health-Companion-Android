package com.healthcompanion.android.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Restores future alarms from the locally persisted schedule after reboot or app replacement. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) return

        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val repository = ReminderRepository(context)
                val scheduler = ReminderScheduler(context)
                repository.future().forEach { reminder ->
                    scheduler.schedule(
                        reminder.id,
                        reminder.triggerAtMillis,
                        reminder.medicineName,
                        reminder.doseLabel
                    )
                }
            } finally {
                pending.finish()
            }
        }
    }
}
