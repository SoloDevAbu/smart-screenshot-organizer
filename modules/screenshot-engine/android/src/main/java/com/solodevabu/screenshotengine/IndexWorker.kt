package com.solodevabu.screenshotengine

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException

/** Runs the queue in the background. Unlike Expo's background task, it does not wait for a network. */
class IndexWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    return try {
      while (QueueRunner.run(applicationContext, BATCH) > 0) Unit
      Result.success()
    } catch (error: CancellationException) {
      throw error
    } catch (error: SecurityException) {
      // Trying again soon does not help while photo access is off.
      Result.success()
    } catch (error: Exception) {
      Result.retry()
    }
  }

  companion object {
    private const val NAME = "screenshot-indexing"

    /** The open app gets its turn after this many images. */
    private const val BATCH = 20

    fun schedule(context: Context) {
      val constraints = Constraints.Builder().setRequiresBatteryNotLow(true).build()
      val request = PeriodicWorkRequestBuilder<IndexWorker>(6, TimeUnit.HOURS)
        .setConstraints(constraints)
        .build()
      WorkManager.getInstance(context)
        .enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    fun cancel(context: Context) {
      WorkManager.getInstance(context).cancelUniqueWork(NAME)
    }
  }
}
