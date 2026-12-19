package com.healthcompanion.android

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Medication
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.Today
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import com.healthcompanion.android.network.*
import com.healthcompanion.android.reminders.*
import com.healthcompanion.android.ui.*
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private enum class HomeTab { Today, Medicines, History, Profile }

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ReminderNotifications.createChannel(this)
        setContent {
            TendedTheme {
                Surface(Modifier.fillMaxSize(), color = TendedCanvas) {
                    HealthCompanionApp {
                        AlarmAccess.exactAlarmSettingsIntent(this)?.let(::startActivity)
                    }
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
        user != null -> IndividualDashboard(user!!, sessions, onRequestExactAlarm) {
            auth.signOut(); user = null; mode = "choose"
        }
        mode == "individual" -> LoginScreen({ mode = "choose" }, auth) { user = it }
        mode == "enterprise" -> EnterpriseIntro { mode = "choose" }
        else -> ModeSelection({ mode = "individual" }, { mode = "enterprise" })
    }
}

@Composable
private fun BrandHeader(subtitle: String? = null) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        TendedMark()
        Spacer(Modifier.width(11.dp))
        Column {
            Text("tended", color = TendedInk, fontSize = 27.sp, fontWeight = FontWeight.Bold, letterSpacing = (-1).sp)
            if (subtitle != null) Text(subtitle, color = TendedMuted, fontSize = 13.sp)
        }
    }
}

@Composable
private fun ModeSelection(onIndividual: () -> Unit, onEnterprise: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        BrandHeader("Care, connected.")
        Spacer(Modifier.height(42.dp))
        Text("A little more care,\nevery day.", color = TendedInk, fontSize = 34.sp, lineHeight = 39.sp, fontWeight = FontWeight.SemiBold)
        Text("Choose how you want to use Tended.", color = TendedMuted, modifier = Modifier.padding(top = 12.dp, bottom = 25.dp))
        Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Icon(Icons.Outlined.Today, null, tint = TendedTeal, modifier = Modifier.size(28.dp))
                Text("Individual", color = TendedInk, fontSize = 21.sp, fontWeight = FontWeight.SemiBold)
                Text("Your medicines, reminders and personal care routine in one calm space.", color = TendedMuted)
                Button(onClick = onIndividual, modifier = Modifier.fillMaxWidth()) { Text("Continue as Individual") }
            }
        }
        Spacer(Modifier.height(14.dp))
        Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = TendedInk)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("FOR CARE TEAMS", color = TendedAmber, fontSize = 11.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.5.sp)
                Text("Enterprise", color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.SemiBold)
                Text("Coordinate patients, staff and medication rounds across your organisation.", color = Color(0xFFD2DEDF))
                OutlinedButton(onClick = onEnterprise, modifier = Modifier.fillMaxWidth()) { Text("Explore Enterprise", color = Color.White) }
                Text("Plans for 4, 10 or custom staff seats", color = Color(0xFFB6C7CA), fontSize = 12.sp)
            }
        }
    }
}

@Composable
private fun LoginScreen(onBack: () -> Unit, auth: AuthRepository, onSignedIn: (UserDto) -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        BrandHeader("Your personal care companion")
        Spacer(Modifier.height(40.dp))
        Text("Welcome back", color = TendedInk, fontSize = 30.sp, fontWeight = FontWeight.SemiBold)
        Text("Sign in to continue your care journey.", color = TendedMuted, modifier = Modifier.padding(top = 8.dp, bottom = 24.dp))
        OutlinedTextField(email, { email = it; error = null }, label = { Text("Email address") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(password, { password = it; error = null }, label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 10.dp)) }
        Button(onClick = {
            if (email.isBlank() || password.isBlank()) error = "Enter your email and password."
            else {
                busy = true; error = null
                scope.launch {
                    try { onSignedIn(auth.login(email, password)) }
                    catch (_: Exception) { error = "Sign-in failed. Check your connection and credentials." }
                    finally { busy = false }
                }
            }
        }, enabled = !busy, modifier = Modifier.fillMaxWidth().padding(top = 22.dp)) {
            if (busy) CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp) else Text("Sign in")
        }
        TextButton(onClick = onBack, modifier = Modifier.align(Alignment.CenterHorizontally)) { Text("Back to welcome") }
    }
}

@Composable
private fun EnterpriseIntro(onBack: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center) {
        BrandHeader("Care teams, connected.")
        Spacer(Modifier.height(30.dp))
        Text("Tended for organisations", color = TendedInk, fontSize = 28.sp, fontWeight = FontWeight.SemiBold)
        Text("A shared workspace for hospitals, clinics and care providers.", color = TendedMuted, modifier = Modifier.padding(top = 8.dp, bottom = 18.dp))
        listOf(
            "Organisation owners" to "Manage sites, subscriptions and staff seats.",
            "Managers" to "Coordinate teams, assignments and daily operations.",
            "Doctors" to "Review assigned patients and care plans.",
            "Nurses & caretakers" to "Access assigned patients and record care activity."
        ).forEach { item ->
            Card(Modifier.fillMaxWidth().padding(bottom = 8.dp), shape = RoundedCornerShape(15.dp)) {
                Column(Modifier.padding(14.dp)) {
                    Text(item.first, color = TendedInk, fontWeight = FontWeight.SemiBold)
                    Text(item.second, color = TendedMuted, fontSize = 13.sp)
                }
            }
        }
        Text("Plans: 4 staff · 10 staff · Custom", color = TendedTeal, fontWeight = FontWeight.SemiBold)
        Text("Enterprise sign-in requires tenant, membership and role APIs before hospital use.", color = TendedMuted, fontSize = 12.sp, modifier = Modifier.padding(top = 10.dp))
        TextButton(onClick = onBack) { Text("Back") }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun IndividualDashboard(user: UserDto, sessions: SessionStore, onRequestExactAlarm: () -> Unit, onSignOut: () -> Unit) {
    val context = LocalContext.current
    val repository = remember(sessions) { CareRepository(ApiClient.care(sessions)) }
    val reminderPlan = remember(context) { ReminderPlan(context) }
    var patientName by remember { mutableStateOf("Loading patient…") }
    var doses by remember { mutableStateOf<List<DoseDto>>(emptyList()) }
    var medicines by remember { mutableStateOf<List<MedicineDto>>(emptyList()) }
    var history by remember { mutableStateOf<List<DoseDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var selectedTab by remember { mutableStateOf(HomeTab.Today) }
    var exactAccess by remember { mutableStateOf(Build.VERSION.SDK_INT < 31) }
    var notificationAccess by remember { mutableStateOf(Build.VERSION.SDK_INT < 33 ||
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) }
    val scope = rememberCoroutineScope()
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    val today = remember { LocalDate.now() }
    val todayText = today.format(DateTimeFormatter.ISO_LOCAL_DATE)

    suspend fun refresh() {
        loading = true; error = null
        try {
            val patient = repository.patients().firstOrNull()
            if (patient == null) {
                patientName = "No patient profile yet"; doses = emptyList(); medicines = emptyList(); history = emptyList()
            } else {
                patientName = patient.name
                doses = repository.doses(todayText, patient.id)
                medicines = repository.medicines(patient.id)
                val recent = mutableListOf<DoseDto>()
                for (offset in 0..6) recent += repository.doses(today.minusDays(offset.toLong()).format(DateTimeFormatter.ISO_LOCAL_DATE), patient.id)
                history = recent.sortedWith(compareByDescending<DoseDto> { it.date ?: "" }.thenBy { it.time })
                doses.filter { it.status.equals("pending", true) }.forEach { dose ->
                    val at = runCatching {
                        LocalDate.parse(dose.date ?: todayText).atTime(LocalTime.parse(dose.time))
                            .atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
                    }.getOrNull()
                    if (at != null && at > System.currentTimeMillis()) reminderPlan.schedule(reminderId(dose.id), at, dose.medName, dose.strength)
                }
            }
            exactAccess = ReminderScheduler(context).canScheduleExactAlarms()
            notificationAccess = Build.VERSION.SDK_INT < 33 ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED
        } catch (_: Exception) { error = "Couldn't load your care plan. Check your connection and try again." }
        finally { loading = false }
    }

    LaunchedEffect(user.id) { refresh() }
    Scaffold(
        containerColor = TendedCanvas,
        topBar = {
            TopAppBar(title = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    TendedMark(Modifier.size(30.dp)); Spacer(Modifier.width(9.dp))
                    Column {
                        Text("tended", color = TendedInk, fontWeight = FontWeight.Bold, fontSize = 21.sp)
                        Text("Good " + greeting() + ", " + user.displayName.substringBefore(" "), color = TendedMuted, fontSize = 11.sp)
                    }
                }
            }, colors = TopAppBarDefaults.topAppBarColors(containerColor = TendedCanvas))
        },
        bottomBar = {
            NavigationBar(containerColor = Color.White) {
                NavigationBarItem(selectedTab == HomeTab.Today, { selectedTab = HomeTab.Today }, icon = { Icon(Icons.Outlined.Today, null) }, label = { Text("Today") })
                NavigationBarItem(selectedTab == HomeTab.Medicines, { selectedTab = HomeTab.Medicines }, icon = { Icon(Icons.Outlined.Medication, null) }, label = { Text("Medicines") })
                NavigationBarItem(selectedTab == HomeTab.History, { selectedTab = HomeTab.History }, icon = { Icon(Icons.Outlined.CalendarMonth, null) }, label = { Text("History") })
                NavigationBarItem(selectedTab == HomeTab.Profile, { selectedTab = HomeTab.Profile }, icon = { Icon(Icons.Outlined.PersonOutline, null) }, label = { Text("Profile") })
            }
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            if (!exactAccess || !notificationAccess) Card(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = Color(0xFFFFF3DF))
            ) {
                Column(Modifier.padding(12.dp)) {
                    Text("Set up your reminders", color = TendedInk, fontWeight = FontWeight.SemiBold)
                    Text("Allow notifications and exact alarms for timely medicine reminders.", color = TendedMuted, fontSize = 12.sp)
                    TextButton(onClick = {
                        if (Build.VERSION.SDK_INT >= 33 && !notificationAccess) permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        if (!exactAccess) onRequestExactAlarm()
                    }) { Text("Enable reminder access") }
                }
            }
            when {
                loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                error != null -> Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(error!!, color = TendedMuted)
                    OutlinedButton(onClick = { scope.launch { refresh() } }) { Text("Try again") }
                }
                else -> when (selectedTab) {
                    HomeTab.Today -> TodayScreen(
                        patientName = patientName,
                        doses = doses,
                        onTake = { dose -> scope.launch {
                            runCatching {
                                repository.markTaken(dose.id)
                                reminderPlan.cancel(reminderId(dose.id))
                                doses = doses.map { if (it.id == dose.id) it.copy(status = "taken") else it }
                                history = history.map { if (it.id == dose.id) it.copy(status = "taken") else it }
                            }.onFailure { error = "Couldn't update this dose. Please try again." }
                        } },
                        onSkip = { dose -> scope.launch {
                            runCatching {
                                repository.skip(dose.id)
                                reminderPlan.cancel(reminderId(dose.id))
                                doses = doses.map { if (it.id == dose.id) it.copy(status = "skipped") else it }
                                history = history.map { if (it.id == dose.id) it.copy(status = "skipped") else it }
                            }.onFailure { error = "Couldn't skip this dose. Please try again." }
                        } },
                        onUndo = { dose -> scope.launch {
                            runCatching {
                                repository.undo(dose.id)
                                doses = doses.map { if (it.id == dose.id) it.copy(status = "pending") else it }
                                history = history.map { if (it.id == dose.id) it.copy(status = "pending") else it }
                            }.onFailure { error = "Couldn't undo this dose. Please try again." }
                        } }
                    )
                    HomeTab.Medicines -> MedicinesScreen(patientName, medicines)
                    HomeTab.History -> HistoryScreen(history) { dose -> scope.launch {
                        runCatching {
                            repository.undo(dose.id)
                            doses = doses.map { if (it.id == dose.id) it.copy(status = "pending") else it }
                            history = history.map { if (it.id == dose.id) it.copy(status = "pending") else it }
                        }.onFailure { error = "Couldn't undo this dose. Please try again." }
                    } }
                    HomeTab.Profile -> ProfileScreen(user, patientName, { scope.launch { refresh() } }, onSignOut)
                }
            }
        }
    }
}

@Composable
private fun TodayScreen(
    patientName: String,
    doses: List<DoseDto>,
    onTake: (DoseDto) -> Unit,
    onSkip: (DoseDto) -> Unit,
    onUndo: (DoseDto) -> Unit
) {
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Column(Modifier.padding(top = 10.dp, bottom = 3.dp)) {
                Text("Today", color = TendedInk, fontSize = 29.sp, fontWeight = FontWeight.SemiBold)
                Text(LocalDate.now().format(DateTimeFormatter.ofPattern("EEEE, d MMMM")) + " · " + patientName, color = TendedMuted)
            }
        }
        item {
            val completed = doses.count { it.status.equals("taken", true) }
            Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = TendedInk)) {
                Row(Modifier.fillMaxWidth().padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Your daily progress", color = Color(0xFFB7CFCC), fontSize = 12.sp)
                        Text(completed.toString() + " of " + doses.size + " doses completed", color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.SemiBold)
                        Text("One step at a time. You've got this.", color = Color(0xFFD3E0DE), fontSize = 12.sp)
                    }
                    Box(Modifier.size(54.dp).clip(CircleShape).background(TendedTeal), contentAlignment = Alignment.Center) {
                        Text(if (doses.isEmpty()) "—" else (completed * 100 / doses.size).toString() + "%", color = Color.White, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
        item { Text("Scheduled doses", color = TendedInk, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 6.dp)) }
        if (doses.isEmpty()) item { EmptyState("Nothing scheduled today", "Your upcoming medicine doses will appear here.") }
        else items(doses, key = { it.id }) { dose -> DoseCard(dose, { onTake(dose) }, { onSkip(dose) }, { onUndo(dose) }) }
        item { Spacer(Modifier.height(10.dp)) }
    }
}

@Composable
private fun DoseCard(dose: DoseDto, onTake: () -> Unit, onSkip: () -> Unit, onUndo: () -> Unit) {
    val taken = dose.status.equals("taken", true)
    val skipped = dose.status.equals("skipped", true)
    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.fillMaxWidth().padding(15.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(if (taken) TendedMint else Color(0xFFFFF0E9)), contentAlignment = Alignment.Center) {
                    Icon(Icons.Outlined.Medication, null, tint = if (taken) TendedTeal else TendedCoral)
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(dose.medName, color = TendedInk, fontWeight = FontWeight.SemiBold)
                    Text(listOf(dose.strength, dose.time).filter { it.isNotBlank() }.joinToString(" · "), color = TendedMuted, fontSize = 12.sp)
                    Text(dose.status.replaceFirstChar { it.uppercase() }, color = if (taken) TendedTeal else TendedMuted, fontSize = 12.sp)
                }
            }
            if (!taken && !skipped) {
                Row(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onSkip) { Text("Skip", color = TendedMuted) }
                    Spacer(Modifier.width(6.dp))
                    Button(onClick = onTake) { Text("Mark taken") }
                }
            } else {
                TextButton(onClick = onUndo, modifier = Modifier.align(Alignment.End)) { Text("Undo") }
            }
        }
    }
}

@Composable
private fun MedicinesScreen(patientName: String, medicines: List<MedicineDto>) {
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(11.dp)) {
        item {
            Column(Modifier.padding(top = 14.dp, bottom = 5.dp)) {
                Text("Medicines", color = TendedInk, fontSize = 29.sp, fontWeight = FontWeight.SemiBold)
                Text("Your active care plan · " + patientName, color = TendedMuted)
            }
        }
        if (medicines.isEmpty()) item { EmptyState("No medicines found", "Your prescribed medicines will show here once added to your care plan.") }
        items(medicines, key = { it.id }) { medicine ->
            Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(medicine.name, color = TendedInk, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text(listOf(medicine.strength, medicine.form).filter { it.isNotBlank() }.joinToString(" · "), color = TendedMuted, fontSize = 13.sp)
                    Text(if (medicine.times.isEmpty()) "Schedule not available" else medicine.times.joinToString("  ·  "), color = TendedTeal, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                    Text(if (medicine.pauseStartDate != null) "Paused" else if (medicine.endedOn == null) "Active" else "Ended", color = TendedTeal, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable
private fun HistoryScreen(history: List<DoseDto>, onUndo: (DoseDto) -> Unit) {
    LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Column(Modifier.padding(top = 14.dp, bottom = 5.dp)) {
                Text("Dose history", color = TendedInk, fontSize = 29.sp, fontWeight = FontWeight.SemiBold)
                Text("Your last seven days", color = TendedMuted)
            }
        }
        if (history.isEmpty()) item { EmptyState("No history yet", "Recorded doses will appear here.") }
        items(history, key = { it.id + (it.date ?: "") }) { dose ->
            Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Row(Modifier.fillMaxWidth().padding(15.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(dose.medName, color = TendedInk, fontWeight = FontWeight.SemiBold)
                        Text((dose.date ?: "Today") + " · " + dose.time, color = TendedMuted, fontSize = 12.sp)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(dose.status.replaceFirstChar { it.uppercase() }, color = if (dose.status.equals("taken", true)) TendedTeal else TendedMuted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        if (dose.status.equals("taken", true) || dose.status.equals("skipped", true)) {
                            TextButton(onClick = { onUndo(dose) }) { Text("Undo") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfileScreen(user: UserDto, patientName: String, onRefresh: () -> Unit, onSignOut: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(13.dp)) {
        Text("Profile", color = TendedInk, fontSize = 29.sp, fontWeight = FontWeight.SemiBold)
        Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(18.dp)) {
                Text(user.displayName, color = TendedInk, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
                Text(user.email, color = TendedMuted)
                Spacer(Modifier.height(14.dp))
                Text("Patient profile", color = TendedMuted, fontSize = 12.sp)
                Text(patientName, color = TendedInk, fontWeight = FontWeight.Medium)
            }
        }
        OutlinedButton(onClick = onRefresh, modifier = Modifier.fillMaxWidth()) { Text("Refresh care plan") }
        Button(onClick = onSignOut, modifier = Modifier.fillMaxWidth()) { Text("Sign out") }
        Text("Tended · Care, connected.", color = TendedMuted, fontSize = 12.sp)
    }
}

@Composable
private fun EmptyState(title: String, message: String) {
    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.fillMaxWidth().padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(Icons.Outlined.Today, null, tint = TendedTeal, modifier = Modifier.size(32.dp))
            Text(title, color = TendedInk, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 10.dp))
            Text(message, color = TendedMuted, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
        }
    }
}

private fun reminderId(id: String): Int = id.hashCode().let { if (it == 0) 1 else it }
private fun greeting(): String = when (LocalTime.now().hour) {
    in 5..11 -> "morning"
    in 12..16 -> "afternoon"
    else -> "evening"
}
