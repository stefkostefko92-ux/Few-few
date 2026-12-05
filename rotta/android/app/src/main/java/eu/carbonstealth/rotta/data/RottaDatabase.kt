package eu.carbonstealth.rotta.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [
        TripEntity::class, StopEntity::class, ParcelEntity::class, OutboxOp::class, ProofEntity::class,
        TrackEntity::class, TrackSessionEntity::class, MessageEntity::class, HoursCacheEntity::class,
    ],
    version = 9,
    exportSchema = true,
)
abstract class RottaDatabase : RoomDatabase() {
    abstract fun trips(): TripDao
    abstract fun outbox(): OutboxDao
    abstract fun proofs(): ProofDao
    abstract fun track(): TrackDao
    abstract fun chat(): ChatDao
    abstract fun hours(): HoursDao

    companion object {
        /** 1 → 2: the server time a fix may not precede (TrackSessionEntity.notBefore). */
        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE track_session ADD COLUMN notBefore INTEGER")
            }
        }

        /** 2 → 3: the chat with the office and the trip version for "trip changed" notifications (inv. 33–34). */
        val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE trip ADD COLUMN version INTEGER NOT NULL DEFAULT 0")
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `message` (`localId` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                        "`serverId` TEXT, `opId` TEXT, `fromDriver` INTEGER NOT NULL, `body` TEXT NOT NULL, " +
                        "`createdAt` INTEGER NOT NULL, `state` TEXT NOT NULL, `readByOfficeAt` INTEGER, " +
                        "`fromServer` INTEGER NOT NULL)",
                )
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_message_serverId` ON `message` (`serverId`)")
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_message_opId` ON `message` (`opId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_message_createdAt` ON `message` (`createdAt`)")
            }
        }

        /** 3 → 4: the driver's delay signal, in the queue and as the server keeps it (inv. 37). */
        val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE outbox ADD COLUMN minutes INTEGER")
                db.execSQL("ALTER TABLE stop ADD COLUMN delayEtaAt INTEGER")
            }
        }

        /** 4 → 5: the pre-trip check — in the queue and as the server confirmed it (inv. 38). */
        val MIGRATION_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE outbox ADD COLUMN tripId TEXT")
                db.execSQL("ALTER TABLE outbox ADD COLUMN payload TEXT")
                db.execSQL("ALTER TABLE trip ADD COLUMN checklistAt INTEGER")
            }
        }

        /** 5 → 6: the planned leg to each stop (inv. 39). */
        val MIGRATION_5_6 = object : Migration(5, 6) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE stop ADD COLUMN legDistanceM INTEGER")
                db.execSQL("ALTER TABLE stop ADD COLUMN legDurationS INTEGER")
            }
        }

        /** 6 → 7: the odometer at the start and at the end of the trip (inv. 40). */
        val MIGRATION_6_7 = object : Migration(6, 7) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE outbox ADD COLUMN km INTEGER")
                db.execSQL("ALTER TABLE trip ADD COLUMN odometerStartKm INTEGER")
                db.execSQL("ALTER TABLE trip ADD COLUMN odometerEndKm INTEGER")
            }
        }

        /** 7 → 8: the stop detail — the order, what the place needs, the loading metres and „Letta“ (inv. 47). */
        val MIGRATION_7_8 = object : Migration(7, 8) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE stop ADD COLUMN version INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE stop ADD COLUMN readVersion INTEGER")
                db.execSQL("ALTER TABLE stop ADD COLUMN commessaId TEXT")
                db.execSQL("ALTER TABLE stop ADD COLUMN commessaNumber INTEGER")
                db.execSQL("ALTER TABLE stop ADD COLUMN commessaYear INTEGER")
                db.execSQL("ALTER TABLE stop ADD COLUMN commessaRef TEXT")
                db.execSQL("ALTER TABLE stop ADD COLUMN commessaCustomer TEXT")
                db.execSQL("ALTER TABLE stop ADD COLUMN needs TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE stop ADD COLUMN loadingDm INTEGER")
                db.execSQL("ALTER TABLE outbox ADD COLUMN version INTEGER")
            }
        }

        /** 8 → 9: the last answer of the payroll hours, per month (inv. 48); the queue needs no new column. */
        val MIGRATION_8_9 = object : Migration(8, 9) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `hours_cache` (`month` TEXT NOT NULL, `json` TEXT NOT NULL, " +
                        "`savedAt` INTEGER NOT NULL, PRIMARY KEY(`month`))",
                )
            }
        }

        val MIGRATIONS = arrayOf(
            MIGRATION_1_2, MIGRATION_2_3, MIGRATION_3_4, MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7, MIGRATION_7_8,
            MIGRATION_8_9,
        )

        fun open(context: Context): RottaDatabase =
            Room.databaseBuilder(context, RottaDatabase::class.java, "rotta.db")
                .addMigrations(*MIGRATIONS)
                .build()
    }
}
