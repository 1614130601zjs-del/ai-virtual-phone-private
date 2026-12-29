package app.floatphone.shell

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import android.net.Uri
import org.json.JSONObject

/**
 * Float 安卓现实桥第一层：只提供用户可见、一次性的设备动作。
 * 不做后台监听、不读取通知/通讯录/短信，也不在未授权时绕过系统设置。
 */
class AndroidDeviceBridge(private val context: Context) {
    private fun torchCameraId(): String? = runCatching {
        val manager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        manager.cameraIdList.firstOrNull { id ->
            manager.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
        }
    }.getOrNull()

    fun capabilitiesJson(): String {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        return JSONObject()
            .put("torch", torchCameraId() != null)
            .put("volume", true)
            .put("brightness", true)
            .put("brightnessGranted", Build.VERSION.SDK_INT < 23 || Settings.System.canWrite(context))
            .put("dnd", true)
            .put("dndGranted", Build.VERSION.SDK_INT < 23 || nm.isNotificationPolicyAccessGranted)
            .put("battery", true)
            .put("network", true)
            .toString()
    }

    fun execute(action: String, argsJson: String): String {
        val args = runCatching { JSONObject(argsJson) }.getOrElse { JSONObject() }
        val result = try {
            when (action) {
                "torch" -> {
                    val id = torchCameraId() ?: return fail("这台设备没有可用的闪光灯")
                    val on = args.optBoolean("on", false)
                    (context.getSystemService(Context.CAMERA_SERVICE) as CameraManager).setTorchMode(id, on)
                    JSONObject().put("ok", true).put("on", on)
                }
                "volume" -> {
                    val stream = when (args.optString("stream", "media")) {
                        "media" -> AudioManager.STREAM_MUSIC
                        "ring" -> AudioManager.STREAM_RING
                        "alarm" -> AudioManager.STREAM_ALARM
                        "notification" -> AudioManager.STREAM_NOTIFICATION
                        else -> return fail("未知的音量类型")
                    }
                    val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                    val mode = args.optString("mode", "up")
                    val max = manager.getStreamMaxVolume(stream)
                    when (mode) {
                        "up" -> manager.adjustStreamVolume(stream, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                        "down" -> manager.adjustStreamVolume(stream, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                        "mute" -> manager.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI)
                        "set" -> {
                            val level = args.optInt("level", 50).coerceIn(0, 100)
                            manager.setStreamVolume(stream, (max * level / 100.0).toInt(), AudioManager.FLAG_SHOW_UI)
                        }
                        else -> return fail("未知的音量操作")
                    }
                    JSONObject().put("ok", true).put("current", manager.getStreamVolume(stream)).put("max", max)
                }
                "brightness" -> {
                    if (Build.VERSION.SDK_INT >= 23 && !Settings.System.canWrite(context)) {
                        return JSONObject().put("ok", false).put("reason", "需要「修改系统设置」权限").put("needPermission", "write_settings").toString()
                    }
                    val level = args.optInt("level", 50).coerceIn(1, 100)
                    val value = (level * 255 / 100.0).toInt().coerceIn(1, 255)
                    val ok = Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, value)
                    if (!ok) fail("系统拒绝修改屏幕亮度")
                    else JSONObject().put("ok", true).put("level", level)
                }
                "dnd" -> {
                    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    if (Build.VERSION.SDK_INT >= 23 && !manager.isNotificationPolicyAccessGranted) {
                        return JSONObject().put("ok", false).put("reason", "需要「勿扰模式访问」权限").put("needPermission", "dnd").toString()
                    }
                    val on = args.optBoolean("on", true)
                    manager.setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
                    JSONObject().put("ok", true).put("on", on)
                }
                "snapshot" -> snapshot()
                else -> return fail("暂不支持此设备动作")
            }
        } catch (error: Throwable) {
            fail(error.message ?: "设备动作执行失败")
        }
        return result.toString()
    }

    private fun snapshot(): JSONObject {
        val battery = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        val level = battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = connectivity.activeNetwork
        val caps = network?.let { connectivity.getNetworkCapabilities(it) }
        val networkType = when {
            caps == null -> "offline"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "other"
        }
        return JSONObject().put("ok", true).put("batteryPercent", level).put("network", networkType)
    }

    fun openPermissionSettings(which: String): Boolean {
        val intent = when (which) {
            "write_settings" -> Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS).setData(Uri.parse("package:${context.packageName}"))
            "dnd" -> Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
            else -> return false
        }
        return runCatching {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        }.getOrDefault(false)
    }

    private fun fail(reason: String): String = JSONObject().put("ok", false).put("reason", reason).toString()
}
