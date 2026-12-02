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
        TrackEntity::class, TrackSessionEntity::class,
    ],
    version = 2,
    exportSchema = true,
)
abstract class RottaDatabase : RoomDatabase() {
    abstract fun trips(): TripDao
    abstract fun outbox(): OutboxDao
    abstract fun proofs(): ProofDao
    abstract fun track(): TrackDao

    companion object {
        /** 1 → 2: the server time a fix may not precede (TrackSessionEntity.notBefore). */
        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE track_session ADD COLUMN notBefore INTEGER")
            }
        }

        fun open(context: Context): RottaDatabase =
            Room.databaseBuilder(context, RottaDatabase::class.java, "rotta.db").addMigrations(MIGRATION_1_2).build()
    }
}
