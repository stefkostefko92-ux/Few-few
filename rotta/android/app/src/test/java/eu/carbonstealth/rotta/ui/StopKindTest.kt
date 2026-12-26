package eu.carbonstealth.rotta.ui

import eu.carbonstealth.rotta.R
import eu.carbonstealth.rotta.ui.home.StopKind
import eu.carbonstealth.rotta.ui.theme.Icons
import org.junit.Assert.assertEquals
import org.junit.Test

/** The picture of each stop in „Fermate“ (android/SPEC inv. 46): icon and word, never colour alone. */
class StopKindTest {
    @Test fun `pickup, delivery and return to base each have their own icon and word`() {
        assertEquals(Icons.Outbox to R.string.kind_pickup, StopKind.of("PICKUP").let { it.icon to it.label })
        assertEquals(Icons.MoveToInbox to R.string.kind_delivery, StopKind.of("DELIVERY").let { it.icon to it.label })
        assertEquals(Icons.Warehouse to R.string.kind_return, StopKind.of("RETURN").let { it.icon to it.label })
        assertEquals(3, StopKind.entries.map { it.icon }.distinct().size)
    }

    @Test fun `a kind from a newer server shows as a delivery`() {
        assertEquals(StopKind.DELIVERY, StopKind.of("TRANSFER"))
        assertEquals(StopKind.DELIVERY, StopKind.of(""))
    }
}
