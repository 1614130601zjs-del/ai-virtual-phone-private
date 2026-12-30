package app.floatphone.shell

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

object ChatStreakReminderScheduler {
    private const val PREFS = "chat_streak_reminder"
    private const val SNAPSHOT = "snapshot"
    private const val CHANNEL_ID = "chat_streak_reminders"
    private const val REQUEST_CODE = 7355

    fun update(context: Context, snapshotJson: String, time: String = "23:55") {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(SNAPSHOT, snapshotJson).putString("time", time).apply()
        schedule(context)
    }

    fun scheduleFromPrefs(context: Context) = schedule(context)

    private fun schedule(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(SNAPSHOT, "[]") ?: "[]"
        if (runCatching { JSONArray(raw).length() }.getOrDefault(0) == 0) return
        val parts = (prefs.getString("time", "23:55") ?: "23:55").split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull()?.coerceIn(0, 23) ?: 23
        val minute = parts.getOrNull(1)?.toIntOrNull()?.coerceIn(0, 59) ?: 55
        val calendar = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        val intent = Intent(context, ChatStreakReminderReceiver::class.java)
        val pending = PendingIntent.getBroadcast(
            context, REQUEST_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val alarm = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, calendar.timeInMillis, pending)
    }

    internal fun fire(context: Context) {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(SNAPSHOT, "[]") ?: "[]"
        val now = Date()
        val format = SimpleDateFormat("yyyy-MM-dd", Locale.getDefault())
        val today = format.format(now)
        val cal = Calendar.getInstance().apply { time = now; add(Calendar.DAY_OF_YEAR, -1) }
        val yesterday = format.format(cal.time)
        cal.add(Calendar.DAY_OF_YEAR, -1)
        val dayBefore = format.format(cal.time)
        val candidates = runCatching {
            val array = JSONArray(raw)
            (0 until array.length()).mapNotNull { index ->
                val item = array.optJSONObject(index) ?: return@mapNotNull null
                val days = item.optJSONArray("activeDays") ?: JSONArray()
                val active = (0 until days.length()).mapNotNull { days.optString(it).takeIf(String::isNotBlank) }.toSet()
                if (today in active || yesterday !in active || dayBefore !in active) return@mapNotNull null
                item.optString("name").takeIf(String::isNotBlank) ?: "角色"
            }
        }.getOrDefault(emptyList())

        if (candidates.isNotEmpty()) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= 26) {
                manager.createNotificationChannel(
                    NotificationChannel(CHANNEL_ID, "聊天火花提醒", NotificationManager.IMPORTANCE_DEFAULT),
                )
            }
            val open = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val contentIntent = PendingIntent.getActivity(
                context, REQUEST_CODE, open,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val names = candidates.distinct()
            val body = if (names.size <= 3) names.joinToString("、") else names.take(3).joinToString("、") + "等 ${names.size} 个聊天"
            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("今天的聊天火花还没续上")
                .setContentText("$body 的连续记录即将中断，记得去聊两句。")
                .setStyle(NotificationCompat.BigTextStyle().bigText("$body 的连续记录即将中断，记得去聊两句。"))
                .setContentIntent(contentIntent)
                .setAutoCancel(true)
                .build()
            manager.notify(7355, notification)
        }
        schedule(context)
    }
}

class ChatStreakReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        ChatStreakReminderScheduler.fire(context)
    }
}
