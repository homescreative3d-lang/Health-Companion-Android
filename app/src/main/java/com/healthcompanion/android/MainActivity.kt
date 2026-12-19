package com.healthcompanion.android

import android.Manifest
import android.content.Context
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.healthcompanion.android.network.ApiClient
import com.healthcompanion.android.network.AuthRepository
import com.healthcompanion.android.network.CareRepository
import com.healthcompanion.android.network.DoseDto
import com.healthcompanion.android.network.SessionStore
import com.healthcompanion.android.network.UserDto
import com.healthcompanion.android.reminders.AlarmAccess
import com.healthcompanion.android.reminders.ReminderNotifications
import com.healthcompanion.android.reminders.ReminderPlan
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ReminderNotifications.createChannel(this)
        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    HealthCompanionApp(
                        onRequestExactAlarm = {
                            AlarmAccess.exactAlarmSettingsIntent(this)?.let(::startActivity)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun HealthCompanionApp(onRequestExactAlarm: () -> Unit) {
    val context = LocalContext.current
    val sessions = remember { SessionStore(context) }
    val auth = remember { AuthRepository(ApiClient.auth(sessions), sessions) }
    var mode by remember { mutableStateOf("choose") }
    var user by remember { mutableStateOf<UserDto?>(null) }

    when {
        user != null -> IndividualDashboard(
            user = user!!,
            sessions = sessions,
            onRequestExactAlarm = onRequestExactAlarm,
            onSignOut = {
                auth.signOut()
                user = null
                mode = "choose"
            }
        )
        mode == "individual" -> LoginScreen(
            onBack = { mode = "choose" },
            auth = auth,
            onSignedIn = { user = it }
        )
        mode == "enterprise" -> EnterpriseIntro(onBack = { mode = "choose" })
        else -> ModeSelection(
            onIndividual = { mode = "individual" },
            onEnterprise = { mode = "enterprise" }
        )
    }
}

@Composable
private fun ModeSelection(onIndividual: () -> Unit, onEnterprise: () -> Unit) {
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

@Composable
private fun LoginScreen(
    onBack: () -> Unit,
    auth: AuthRepository,
    onSignedIn: (UserDto) -> Unit
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("Welcome back", style = MaterialTheme.typography.headlineMedium)
        Text("Sign in to your Health Companion account.")
        OutlinedTextField(
            value = email, onValueChange = { email = it; error = null },
            label = { Text("Email") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            modifier = Modifier.fillMaxWidth().padding(top = 24.dp)
        )
        OutlinedTextField(
            value = password, onValueChange = { password = it; error = null },
            label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp)
        )
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp)) }
        Button(
            onClick = {
                if (email.isBlank() || password.isBlank()) {
                    error = "Enter your email and password."
                } else {
                    busy = true
                    error = null
                    scope.launch {
                        try {
                            onSignedIn(auth.login(email, password))
                        } catch (e: Exception) {
                            error = "Sign-in failed. Check your connection and credentials."
                        } finally {
                            busy = false
                        }
                    }
                }
            },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().padding(top = 20.dp)
        ) { Text(if (busy) "Signing in…" else "Sign in") }
        TextButton(onClick = onBack) { Text("Back") }
    }
}

@Composable
private fun EnterpriseIntro(onBack: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("Health Companion for organisations", style = MaterialTheme.typography.headlineMedium)
        Text(
            "Enterprise access will be activated through an organisation invitation. " +
                "Managers will manage staff seats, patient assignments and care workflows; " +
                "clinical staff will access only their assigned patients.",
            modifier = Modifier.padding(top = 16.dp)
        )
        Text("Planned seat packages: 4 users · 10 users · Custom", modifier = Modifier.padding(top = 16.dp))
        Text("Enterprise sign-in is not enabled until tenant and role APIs are implemented.", modifier = Modifier.padding(top = 12.dp))
        TextButton(onClick = onBack) { Text("Back") }
    }
}

@Composable
private fun IndividualDashboard(
    user: UserDto,
    sessions: SessionStore,
    onRequestExactAlarm: () -> Unit,
    onSignOut: () -> Unit
) {
    val context = LocalContext.current
    val repository = remember(sessions) { CareRepository(ApiClient.care(sessions)) }
    val reminderPlan = remember(context) { ReminderPlan(context) }
    var patientName by remember { mutableStateOf("Loading patient…") }
    var doses by remember { mutableStateOf<List<DoseDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var exactAccess by remember { mutableStateOf(android.os.Build.VERSION.SDK_INT < 31) }
    var notificationAccess by remember {
        mutableStateOf(
            Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED
        )
    }
    val scope = rememberCoroutineScope()
    val notificationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }
    val today = remember { LocalDate.now().format(DateTimeFormatter.ISO_LOCAL_DATE) }

    suspend fun refresh() {
        loading = true
        error = null
        try {
            val patients = repository.patients()
            val patient = patients.firstOrNull()
            if (patient == null) {
                patientName = "No patient profile yet"
                doses = emptyList()
            } else {
                patientName = patient.name
                val dayDoses = repository.doses(today, patient.id)
                doses = dayDoses
                dayDoses.filter { it.status.equals("pending", true) }.forEach { dose ->
                    val at = runCatching {
                        LocalDate.parse(dose.date ?: today)
                            .atTime(LocalTime.parse(dose.time))
                            .atZone(ZoneId.systemDefault())
                            .toInstant().toEpochMilli()
                    }.getOrNull()
                    if (at != null && at > System.currentTimeMillis()) {
                        reminderPlan.schedule(dose.id.hashCode().let { if (it == 0) 1 else it }, at, dose.medName, dose.strength)
                    }
                }
            }
            exactAccess = com.healthcompanion.android.reminders.ReminderScheduler(context).canScheduleExactAlarms()
            notificationAccess = Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED
        } catch (e: Exception) {
            error = "Couldn't load your care plan. Check your connection and try again."
        } finally {
            loading = false
        }
    }

    LaunchedEffect(user.id) { refresh() }

    Column(Modifier.fillMaxSize().padding(20.dp)) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("Hello, ${user.displayName}", style = MaterialTheme.typography.titleLarge)
                Text(patientName, style = MaterialTheme.typography.bodyMedium)
            }
            TextButton(onClick = onSignOut) { Text("Sign out") }
        }
        if (!exactAccess || !notificationAccess) {
            Card(Modifier.fillMaxWidth().padding(top = 16.dp)) {
                Column(Modifier.padding(16.dp)) {
                    Text("Enable reminder access", style = MaterialTheme.typography.titleMedium)
                    Text("Allow notifications and exact alarms so scheduled medicine reminders can be delivered.")
                    Button(
                        onClick = {
                            if (Build.VERSION.SDK_INT >= 33 &&
                                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
                            ) notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            if (!exactAccess) onRequestExactAlarm()
                        },
                        modifier = Modifier.padding(top = 8.dp)
                    ) { Text("Enable reminder access") }
                }
            }
        }
        Text("Today's medicines", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 24.dp))
        if (loading) {
            CircularProgressIndicator(Modifier.padding(24.dp))
        } else if (error != null) {
            Text(error!!, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 12.dp))
            OutlinedButton(onClick = { scope.launch { refresh() } }) { Text("Retry") }
        } else if (doses.isEmpty()) {
            Text("No doses scheduled for today.", modifier = Modifier.padding(top = 12.dp))
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(doses, key = { it.id }) { dose ->
                    DoseCard(
                        dose = dose,
                        onTake = {
                            scope.launch {
                                runCatching {
                                    repository.markTaken(dose.id)
                                    reminderPlan.cancel(dose.id.hashCode().let { if (it == 0) 1 else it })
                                    doses = doses.map { if (it.id == dose.id) it.copy(status = "taken") else it }
                                }.onFailure { error = "Couldn't update this dose. Please try again." }
                            }
                        }
                    )
                }
            }
        }
        TextButton(onClick = { scope.launch { refresh() } }) { Text("Refresh schedule") }
    }
}

@Composable
private fun DoseCard(dose: DoseDto, onTake: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text(dose.medName, style = MaterialTheme.typography.titleMedium)
                Text(listOf(dose.strength, dose.time).filter { it.isNotBlank() }.joinToString(" • "))
                Text(dose.status.replaceFirstChar { it.uppercase() }, color = MaterialTheme.colorScheme.secondary)
            }
            if (dose.status.equals("pending", true)) {
                Button(onClick = onTake) { Text("Taken") }
            }
        }
    }
}

@Composable
private fun SignedInScreen(user: UserDto, onRequestExactAlarm: () -> Unit, onSignOut: () -> Unit) {
    val context = LocalContext.current
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("Hello, ${user.displayName}", style = MaterialTheme.typography.headlineMedium)
        Text("You're signed in to Health Companion.")
        Button(
            onClick = {
                if (Build.VERSION.SDK_INT >= 33 &&
                    context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
                ) permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                onRequestExactAlarm()
            },
            modifier = Modifier.fillMaxWidth().padding(top = 24.dp)
        ) { Text("Set up medicine reminders") }
        Text("Allow notifications and exact alarms in Android settings for scheduled reminders. Device settings can still affect delivery.")
        TextButton(onClick = onSignOut) { Text("Sign out") }
    }
}
