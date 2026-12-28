package com.solodevabu.screenshotengine

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Runs the queue in the background. Unlike Expo's background task, it does not wait for a network. */
class IndexWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    QueueRunner.run(applicationContext)
    return Result.success()
  }

  companion object {
    private const val NAME = "screenshot-indexing"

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
