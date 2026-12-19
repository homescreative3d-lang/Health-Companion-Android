package com.healthcompanion.android.reminders

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Alarm restore hook. Persisted schedule rehydration is wired in the Room repository slice.
 * This receiver deliberately does not invent schedules when no local schedule cache exists.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            // TODO: enqueue schedule restoration from persisted Room reminder rows.
        }
    }
}
