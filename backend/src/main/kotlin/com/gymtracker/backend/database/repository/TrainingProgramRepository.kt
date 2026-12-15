package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.TrainingProgram
import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import java.util.UUID

@Repository
interface TrainingProgramRepository : JpaRepository<TrainingProgram, Long> {
    fun findAllByUserIdOrderByUpdatedAtDesc(userId: UUID): List<TrainingProgram>

    fun findByIdAndUserId(id: Long, userId: UUID): TrainingProgram?

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM TrainingProgram p WHERE p.id = :id AND p.user.id = :userId")
    fun lockOwned(id: Long, userId: UUID): TrainingProgram?

    fun findFirstByUserIdAndActiveIsTrue(userId: UUID): TrainingProgram?

    fun existsByUserIdAndActiveIsTrue(userId: UUID): Boolean

    fun countByUserId(userId: UUID): Long

    /**
     * Makes all programs of the user not active, at once. Run it before another program
     * becomes active, because the database allows one active program for each user.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("UPDATE TrainingProgram p SET p.active = false WHERE p.user.id = :userId AND p.active = true")
    fun clearActive(userId: UUID): Int
}
