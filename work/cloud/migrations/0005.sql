ALTER TABLE trip_latest ADD COLUMN status TEXT NOT NULL DEFAULT 'en_route' CHECK(status IN ('en_route','arrived'));
