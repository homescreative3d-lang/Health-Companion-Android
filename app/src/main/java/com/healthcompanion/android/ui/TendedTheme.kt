package com.healthcompanion.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

val TendedInk = Color(0xFF0F2A33)
val TendedTeal = Color(0xFF0B7A6E)
val TendedMint = Color(0xFFE8F4F0)
val TendedCoral = Color(0xFFE77D6D)
val TendedBlue = Color(0xFF6B9DB5)
val TendedAmber = Color(0xFFF0B45C)
val TendedCanvas = Color(0xFFF5F7F6)
val TendedMuted = Color(0xFF65777C)

private val TendedColors = lightColorScheme(
    primary = TendedTeal,
    onPrimary = Color.White,
    secondary = TendedCoral,
    background = TendedCanvas,
    surface = Color.White,
    onSurface = TendedInk,
    onBackground = TendedInk,
    error = Color(0xFFB3261E)
)

@Composable
fun TendedTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = TendedColors, content = content)
}

/** Four-colour Tended mark, matching the web brand's daypart/check motif. */
@Composable
fun TendedMark(modifier: Modifier = Modifier) {
    androidx.compose.foundation.layout.Column(
        modifier = modifier.size(42.dp),
        verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(3.dp)
    ) {
        androidx.compose.foundation.layout.Row(
            horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(3.dp)
        ) {
            Box(Modifier.weight(1f).size(width = 18.dp, height = 18.dp).clip(RoundedCornerShape(topStart = 7.dp)).background(TendedAmber))
            Box(Modifier.weight(1f).size(width = 18.dp, height = 18.dp).clip(RoundedCornerShape(topEnd = 7.dp)).background(TendedTeal))
        }
        androidx.compose.foundation.layout.Row(
            horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(3.dp)
        ) {
            Box(Modifier.weight(1f).size(width = 18.dp, height = 18.dp).clip(RoundedCornerShape(bottomStart = 7.dp)).background(TendedCoral))
            Box(Modifier.weight(1f).size(width = 18.dp, height = 18.dp).clip(RoundedCornerShape(bottomEnd = 7.dp)).background(TendedBlue))
        }
    }
}
