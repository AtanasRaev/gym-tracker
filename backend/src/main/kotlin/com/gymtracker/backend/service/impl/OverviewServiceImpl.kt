package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.TrainingProgram
import com.gymtracker.backend.database.repository.TrainingProgramRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.database.repository.WorkoutSessionRepository
import com.gymtracker.backend.service.OverviewService
import com.gymtracker.backend.service.requireByEmail
import com.gymtracker.backend.web.dto.overview.OverviewDto
import com.gymtracker.backend.web.dto.overview.OverviewProgramDto
import com.gymtracker.backend.web.dto.overview.OverviewVariantDto
import com.gymtracker.backend.web.dto.overview.OverviewVariantSlotDto
import com.gymtracker.backend.web.dto.overview.OverviewWorkoutDto
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.util.UUID

@Service
class OverviewServiceImpl(
    private val userRepository: UserEntityRepository,
    private val programRepository: TrainingProgramRepository,
    private val sessionRepository: WorkoutSessionRepository
) : OverviewService {

    @Transactional(readOnly = true)
    override fun overview(email: String): OverviewDto {
        val user = userRepository.requireByEmail(email)
        return OverviewDto(
            activeProgram = programRepository.findFirstByUserIdAndActiveIsTrue(user.id)?.let { toProgram(it, user.id) },
            inProgress = sessionRepository.findFirstByUserIdAndFinishedAtIsNullOrderByStartedAtDesc(user.id)?.toSummaryDto(),
            recentSessions = sessionRepository
                .findByUserIdOrderByStartedAtDesc(user.id, PageRequest.of(0, RECENT_SESSIONS))
                .map { it.toSummaryDto() },
            programCount = programRepository.countByUserId(user.id)
        )
    }

    private fun toProgram(program: TrainingProgram, userId: UUID): OverviewProgramDto {
        val lastDone: Map<Long, Instant> = sessionRepository
            .findLastFinishedByWorkout(userId, program.id!!)
            .associate { (it[0] as Long) to (it[1] as Instant) }
        val workouts = program.workouts
        // The day of the newest finished session. The next day follows it, and the last day goes back to the first.
        val lastIndex = workouts.indices.maxByOrNull { lastDone[workouts[it].id!!] ?: Instant.MIN }
            ?.takeIf { lastDone.containsKey(workouts[it].id!!) }
        val next = when {
            workouts.isEmpty() -> null
            lastIndex == null -> workouts.first()
            else -> workouts[(lastIndex + 1) % workouts.size]
        }
        return OverviewProgramDto(
            id = program.id!!,
            name = program.name,
            workouts = workouts.map { w ->
                OverviewWorkoutDto(
                    id = w.id!!,
                    name = w.name,
                    position = w.position,
                    exerciseCount = w.exercises.size,
                    lastDoneAt = lastDone[w.id!!],
                    variantSlots = w.exercises.filter { it.alternates.isNotEmpty() }.map { slot ->
                        OverviewVariantSlotDto(
                            id = slot.id!!,
                            variants = slot.variants.map { OverviewVariantDto(it.id!!, it.exercise.id!!, it.exercise.name) }
                        )
                    }
                )
            },
            nextWorkoutId = next?.id
        )
    }

    private companion object {
        const val RECENT_SESSIONS = 5
    }
}
