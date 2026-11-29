package com.gymtracker.backend.database.repository

import com.gymtracker.backend.database.model.Exercise
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.stereotype.Repository

@Repository
interface ExerciseRepository : JpaRepository<Exercise, Long> {
    fun findByExternalSourceAndExternalId(externalSource: String, externalId: String): Exercise?
    fun existsByExternalSource(externalSource: String): Boolean

    fun findAllByNameContainingIgnoreCase(name: String, pageable: Pageable): Page<Exercise>
}