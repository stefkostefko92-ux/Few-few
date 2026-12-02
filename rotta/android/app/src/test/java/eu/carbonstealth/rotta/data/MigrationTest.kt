package eu.carbonstealth.rotta.data

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * A phone with yesterday's database keeps its open run and queue after the update (Room schema 1 → 2). The v1
 * database is built from the exported schema; opening it with v2 runs the migration and Room validates the result
 * against schema 2, so a wrong migration fails here.
 */
@RunWith(RobolectricTestRunner::class)
@Config(application = Application::class)
class MigrationTest {
    private val context: Context = ApplicationProvider.getApplicationContext<Application>()

    private fun createV1(name: String) {
        val schema = Json.parseToJsonElement(File("schemas/eu.carbonstealth.rotta.data.RottaDatabase/1.json").readText())
            .jsonObject.getValue("database").jsonObject
        context.deleteDatabase(name)
        val db = context.openOrCreateDatabase(name, Context.MODE_PRIVATE, null)
        schema.getValue("entities").jsonArray.forEach { e ->
            val o = e.jsonObject
            val table = o.getValue("tableName").jsonPrimitive.content
            db.execSQL(o.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table))
            o["indices"]?.jsonArray?.forEach { i -> db.execSQL(i.jsonObject.getValue("createSql").jsonPrimitive.content.replace("\${TABLE_NAME}", table)) }
        }
        schema.getValue("setupQueries").jsonArray.forEach { db.execSQL(it.jsonPrimitive.content) }
        db.execSQL("INSERT INTO track_session (localId, tripId, serverId, startedAt, state, lastFixAt) VALUES ('L1', 'T1', 'S1', 1000, 'ACTIVE', NULL)")
        db.execSQL("INSERT INTO track_queue (localSession, kind, tripId, recordedAt, lat, lng, accuracyM) VALUES ('L1', 'POSITION', NULL, 2000, 44.5, 11.3, 10)")
        db.version = 1
        db.close()
    }

    @Test fun `1 to 2 keeps the open run and the queue`() = runTest {
        createV1("migrate.db")
        val room = Room.databaseBuilder(context, RottaDatabase::class.java, "migrate.db")
            .addMigrations(RottaDatabase.MIGRATION_1_2)
            .allowMainThreadQueries()
            .build()
        val run = room.track().session("L1")
        assertEquals(TrackSessionEntity.ACTIVE, run?.state)
        assertNull(run?.notBefore)
        assertEquals(1, room.track().positionCount())
        room.close()
    }
}
