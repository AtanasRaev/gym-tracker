package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.MuscleGroupRepository
import com.gymtracker.backend.service.ExerciseService
import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class ExerciseServiceImpl(
    private val exerciseRepository: ExerciseRepository,
    private val muscleGroupRepository: MuscleGroupRepository
) : ExerciseService {

    @Transactional(readOnly = true)
    override fun findAll(
        pageable: Pageable,
        query: String?,
        primaryMuscle: String?,
        secondaryMuscle: String?
    ): Page<ExerciseResponseDto> {
        val namePattern = query?.trim().orEmpty().lowercase()
            .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        return exerciseRepository
            .search(namePattern, primaryMuscle?.trim().orEmpty(), secondaryMuscle?.trim().orEmpty(), pageable)
            .map { it.toDto() }
    }

    @Transactional(readOnly = true)
    override fun findMuscles(): List<String> = muscleGroupRepository.findUsedMuscleNames()

    private fun Exercise.toDto() = ExerciseResponseDto(
        id = requireNotNull(id),
        name = name,
        category = category?.name,
        level = level?.name,
        equipment = equipment?.name,
        force = force?.name,
        mechanic = mechanic?.name,
        primaryMuscles = primaryMuscles.map { it.name }.sorted(),
        secondaryMuscles = secondaryMuscles.map { it.name }.sorted(),
        imageUrls = images.map { it.url },
        instructions = instructions
    )
}
