package com.gymtracker.backend.service

/** Filters the exercise list: only the custom exercises of the user, or only the catalog. */
enum class ExerciseSource {
    CUSTOM,
    CATALOG
}
