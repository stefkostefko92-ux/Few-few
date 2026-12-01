package eu.carbonstealth.rotta.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        TripEntity::class, StopEntity::class, ParcelEntity::class, OutboxOp::class, ProofEntity::class,
        TrackEntity::class, TrackSessionEntity::class,
    ],
    version = 1,
    exportSchema = true,
)
abstract class RottaDatabase : RoomDatabase() {
    abstract fun trips(): TripDao
    abstract fun outbox(): OutboxDao
    abstract fun proofs(): ProofDao
    abstract fun track(): TrackDao

    companion object {
        fun open(context: Context): RottaDatabase =
            Room.databaseBuilder(context, RottaDatabase::class.java, "rotta.db").build()
    }
}
