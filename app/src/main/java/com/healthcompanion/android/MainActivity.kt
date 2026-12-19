package com.healthcompanion.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.healthcompanion.android.reminders.ReminderNotifications

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ReminderNotifications.createChannel(this)
        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    ProductModeScreen(
                        onIndividual = { /* Individual onboarding is the next implementation slice. */ },
                        onEnterprise = { /* Enterprise onboarding follows server tenant APIs. */ }
                    )
                }
            }
        }
    }
}

@Composable
private fun ProductModeScreen(onIndividual: () -> Unit, onEnterprise: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("Health Companion", style = MaterialTheme.typography.headlineLarge)
        Text("Care, connected.", style = MaterialTheme.typography.bodyLarge)
        Card(modifier = Modifier.padding(top = 32.dp)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Individual", style = MaterialTheme.typography.titleLarge)
                Text("Manage your medicines, reminders and personal dose history.")
                Button(onClick = onIndividual) { Text("Continue as Individual") }
            }
        }
        Card(modifier = Modifier.padding(top = 16.dp)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Enterprise", style = MaterialTheme.typography.titleLarge)
                Text("For hospitals, clinics and care teams managing patients together.")
                Button(onClick = onEnterprise) { Text("Continue as Enterprise") }
            }
        }
    }
}
