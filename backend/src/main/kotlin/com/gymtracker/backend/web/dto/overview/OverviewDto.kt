package com.gymtracker.backend.web.dto.overview

import com.gymtracker.backend.web.dto.session.SessionSummaryDto
import java.time.Instant

/** The start page of a logged-in user. */
data class OverviewDto(
    /** The active program, or null when the user has no active program. */
    val activeProgram: OverviewProgramDto?,
    /** The last session that is not finished, or null. */
    val inProgress: SessionSummaryDto?,
    /** The last sessions, newest first. */
    val recentSessions: List<SessionSummaryDto>,
    /** All programs of the user, archived included. 0 means that the user must create one first. */
    val programCount: Long
)

data class OverviewProgramDto(
    val id: Long,
    val name: String,
    /** The days in program order. */
    val workouts: List<OverviewWorkoutDto>,
    /**
     * The day after the day of the last finished session of this program, or the first day.
     * Null when the program has no days.
     */
    val nextWorkoutId: Long?
)

data class OverviewWorkoutDto(
    val id: Long,
    val name: String,
    val position: Int,
    val exerciseCount: Int,
    /** When the user last finished a session of this day, or null. */
    val lastDoneAt: Instant?,
    val variantSlots: List<OverviewVariantSlotDto> = emptyList()
)

data class OverviewVariantSlotDto(
    val id: Long,
    val variants: List<OverviewVariantDto>
)

data class OverviewVariantDto(val id: Long, val exerciseId: Long, val exerciseName: String)
