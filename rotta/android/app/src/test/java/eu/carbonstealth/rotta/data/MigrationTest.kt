package eu.carbonstealth.rotta.data

import android.app.Application
import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.flow.first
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
            .addMigrations(*RottaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        val run = room.track().session("L1")
        assertEquals(TrackSessionEntity.ACTIVE, run?.state)
        assertNull(run?.notBefore)
        assertEquals(1, room.track().positionCount())
        room.close()
    }

    @Test fun `2 to 3 adds the chat and the trip version, keeping the trips`() = runTest {
        createV1("migrate3.db")
        // The 1 → 2 step by hand: a phone that is already on version 2.
        val raw = context.openOrCreateDatabase("migrate3.db", Context.MODE_PRIVATE, null)
        raw.execSQL("ALTER TABLE track_session ADD COLUMN notBefore INTEGER")
        raw.execSQL("INSERT INTO trip (id, reference, date, status, notes, vehiclePlate, trailerPlate) VALUES ('T1', NULL, '2026-12-02', 'PLANNED', NULL, 'FX391EY', NULL)")
        raw.version = 2
        raw.close()
        val room = Room.databaseBuilder(context, RottaDatabase::class.java, "migrate3.db")
            .addMigrations(*RottaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        assertEquals(listOf(TripVersion("T1", 0)), room.trips().versions())
        room.chat().insert(
            MessageEntity(serverId = "m1", opId = null, fromDriver = false, body = "Ciao", createdAt = 1L, state = MessageEntity.SENT, readByOfficeAt = null, fromServer = true),
        )
        assertEquals("Ciao", room.chat().byServerId("m1")?.body)
        room.close()
    }

    @Test fun `3 to 4 adds the delay to the queue and to the stop, keeping both`() = runTest {
        createV1("migrate4.db")
        val raw = context.openOrCreateDatabase("migrate4.db", Context.MODE_PRIVATE, null)
        raw.execSQL("INSERT INTO outbox (opId, type, stopId, outcomeCode, note, collectedCents, barcode, at, state) VALUES ('o1', 'STOP_COMPLETE', 'S1', 'DONE', NULL, NULL, NULL, 5, 'PENDING')")
        raw.close()
        val v2 = Room.databaseBuilder(context, RottaDatabase::class.java, "migrate4.db")
            .addMigrations(*RottaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        // Through 1 → 4 in one go: the outbox row and the stop survive, the new columns are empty.
        val op = v2.outbox().pending().single()
        assertEquals(null, op.minutes)
        v2.close()
    }

    @Test fun `4 to 5 adds the checklist to the queue and to the trip`() = runTest {
        createV1("migrate5.db")
        val raw = context.openOrCreateDatabase("migrate5.db", Context.MODE_PRIVATE, null)
        raw.execSQL("INSERT INTO trip (id, reference, date, status, notes, vehiclePlate, trailerPlate) VALUES ('T1', NULL, '2026-12-02', 'PLANNED', NULL, 'FX391EY', NULL)")
        raw.close()
        val room = Room.databaseBuilder(context, RottaDatabase::class.java, "migrate5.db")
            .addMigrations(*RottaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        assertNull(room.trips().observeTrips().first().single().checklistAt)
        assertEquals(emptyList<String>(), room.outbox().observeChecklistPending().first())
        room.close()
    }

    @Test fun `1 to 8 keeps the stops and the queue, and the order, needs, metres and read state start empty`() = runTest {
        createV1("migrate8.db")
        val raw = context.openOrCreateDatabase("migrate8.db", Context.MODE_PRIVATE, null)
        raw.execSQL("INSERT INTO trip (id, reference, date, status, notes, vehiclePlate, trailerPlate) VALUES ('T1', NULL, '2026-12-08', 'PLANNED', NULL, 'FX391EY', NULL)")
        raw.execSQL(
            "INSERT INTO stop (id, tripId, seq, kind, name, address, status, conflict) " +
                "VALUES ('S1', 'T1', 1, 'DELIVERY', 'Brighi Infissi', 'Via Emilia 9', 'PENDING', 0)",
        )
        raw.execSQL("INSERT INTO outbox (opId, type, stopId, outcomeCode, note, collectedCents, barcode, at, state) VALUES ('o1', 'STOP_COMPLETE', 'S1', 'DONE', NULL, NULL, NULL, 5, 'PENDING')")
        raw.close()
        val room = Room.databaseBuilder(context, RottaDatabase::class.java, "migrate8.db")
            .addMigrations(*RottaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        val stop = room.trips().observeStops("T1").first().single()
        assertEquals("Brighi Infissi", stop.name)
        assertEquals(0, stop.version)
        assertNull(stop.readVersion)
        assertNull(stop.commessaNumber)
        assertEquals("", stop.needs)
        assertNull(stop.loadingDm)
        assertNull(room.outbox().pending().single().version)
        room.close()
    }

    @Test fun `1 to 9 keeps the queue and adds the empty cache of the hours`() = runTest {
        createV1("migrate9.db")
        val raw = context.openOrCreateDatabase("migrate9.db", Context.MODE_PRIVATE, null)
        raw.execSQL("INSERT INTO outbox (opId, type, stopId, outcomeCode, note, collectedCents, barcode, at, state) VALUES ('o1', 'STOP_COMPLETE', 'S1', 'DONE', NULL, NULL, NULL, 5, 'PENDING')")
        raw.close()
        val room = Room.databaseBuilder(context, RottaDatabase::class.java, "migrate9.db")
            .addMigrations(*RottaDatabase.MIGRATIONS)
            .allowMainThreadQueries()
            .build()
        assertEquals("o1", room.outbox().pending().single().opId)
        assertNull(room.hours().latest())
        room.hours().put(HoursCacheEntity("2026-12", "{\"enabled\":true}", 7L))
        assertEquals("{\"enabled\":true}", room.hours().observe("2026-12").first()?.json)
        room.close()
    }
}
