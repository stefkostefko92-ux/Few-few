-- Преди М4 координатите на спирката идваха само от офиса — значи са карфици и не се презаписват (SPEC инв. 59).
UPDATE "Stop" SET "geoSource" = 'PIN' WHERE "geoSource" IS NULL AND "lat" IS NOT NULL AND "lng" IS NOT NULL;
