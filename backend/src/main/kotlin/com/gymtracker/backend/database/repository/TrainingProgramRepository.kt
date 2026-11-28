package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.TrainingProgram
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface TrainingProgramRepository : JpaRepository<TrainingProgram, Long> {
    fun findAllByUserIdOrderByUpdatedAtDesc(userId: UUID): List<TrainingProgram>

    fun findByIdAndUserId(id: Long, userId: UUID): TrainingProgram?
}
