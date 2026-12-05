package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.WorkoutSession
import com.gymtracker.backend.web.dto.session.SessionSummaryDto

/** One row of the session history. The history page and the overview use it. */
internal fun WorkoutSession.toSummaryDto() = SessionSummaryDto(
    id = id!!,
    name = name,
    programWorkoutId = programWorkout?.id,
    startedAt = startedAt,
    finishedAt = finishedAt,
    exerciseCount = exercises.size,
    completedSetCount = exercises.sumOf { e -> e.sets.count { it.completedAt != null } }
)
