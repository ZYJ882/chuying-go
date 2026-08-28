package expo.modules.goonnx

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.FloatBuffer

class ExpoGoOnnxModule : Module() {
  companion object {
    private const val MODEL_ASSET_PATH = "models/kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx"
    private const val MODEL_FILE_NAME = "kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx"
    private const val BOARD_SIZE = 19
    private const val BINARY_PLANES = 22
    private const val GLOBAL_FEATURES = 19
  }

  private val environment: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }
  private var session: OrtSession? = null

  override fun definition() = ModuleDefinition {
    Name("ExpoGoOnnx")

    AsyncFunction("runEmptyBoardDiagnostic") {
      val startedAt = System.nanoTime()
      val activeSession = session ?: environment.createSession(ensureModelFile().absolutePath, OrtSession.SessionOptions()).also { session = it }
      val input = FloatArray(BINARY_PLANES * BOARD_SIZE * BOARD_SIZE)
      val globalInput = FloatArray(GLOBAL_FEATURES)
      val shape = longArrayOf(1, BINARY_PLANES.toLong(), BOARD_SIZE.toLong(), BOARD_SIZE.toLong())

      OnnxTensor.createTensor(environment, FloatBuffer.wrap(input), shape).use { boardTensor ->
        OnnxTensor.createTensor(environment, FloatBuffer.wrap(globalInput), longArrayOf(1, GLOBAL_FEATURES.toLong())).use { globalTensor ->
          val inputs = mapOf("bin_input" to boardTensor, "global_input" to globalTensor)
          activeSession.run(inputs).use { outputs ->
            @Suppress("UNCHECKED_CAST")
            val policy = (outputs[0].value as Array<Array<FloatArray>>)[0][0]
            @Suppress("UNCHECKED_CAST")
            val value = (outputs[1].value as Array<FloatArray>)[0]
            val bestMove = policy.indices.maxByOrNull { policy[it] } ?: -1
            val elapsedMs = (System.nanoTime() - startedAt) / 1_000_000.0
            mapOf(
              "boardSize" to BOARD_SIZE,
              "policyEntries" to policy.size,
              "bestPolicyIndex" to bestMove,
              "bestPolicyLogit" to (if (bestMove >= 0) policy[bestMove] else Float.NaN),
              "value" to value.toList(),
              "elapsedMs" to elapsedMs,
              "modelLoadedFrom" to "app-private storage"
            )
          }
        }
      }
    }
  }

  private fun ensureModelFile(): File {
    val context = requireNotNull(appContext.reactContext)
    val destination = File(context.filesDir, MODEL_FILE_NAME)
    if (destination.exists() && destination.length() > 0L) return destination
    context.assets.open(MODEL_ASSET_PATH).use { input ->
      destination.outputStream().use { output -> input.copyTo(output) }
    }
    return destination
  }
}
