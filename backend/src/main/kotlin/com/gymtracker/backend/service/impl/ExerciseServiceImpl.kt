package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.MuscleGroup
import com.gymtracker.backend.database.model.enums.ExerciseEquipment
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.MuscleGroupRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.exception.FieldException
import com.gymtracker.backend.service.ExerciseService
import com.gymtracker.backend.service.ExerciseSource
import com.gymtracker.backend.service.requireByEmail
import com.gymtracker.backend.web.dto.exercise.ExerciseRequestDto
import com.gymtracker.backend.web.dto.exercise.ExerciseResponseDto
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException
import com.gymtracker.backend.service.normalizeEmail

@Service
class ExerciseServiceImpl(
    private val exerciseRepository: ExerciseRepository,
    private val muscleGroupRepository: MuscleGroupRepository,
    private val userRepository: UserEntityRepository
) : ExerciseService {

    @Transactional(readOnly = true)
    override fun findAll(
        pageable: Pageable,
        email: String?,
        query: String?,
        primaryMuscle: String?,
        secondaryMuscle: String?,
        source: ExerciseSource?,
        equipment: ExerciseEquipment?
    ): Page<ExerciseResponseDto> {
        // A session for a deleted user only sees the catalog
        val userId = email?.let { userRepository.findByEmailIgnoreCase(normalizeEmail(it))?.id }
        return exerciseRepository
            .search(
                userId, namePattern(query), primaryMuscle?.trim().orEmpty(), secondaryMuscle?.trim().orEmpty(),
                source?.name.orEmpty(), equipment, pageable
            )
            .map { it.toDto() }
    }

    @Transactional(readOnly = true)
    override fun findEquipment(
        email: String?,
        query: String?,
        primaryMuscle: String?,
        secondaryMuscle: String?,
        source: ExerciseSource?
    ): List<ExerciseEquipment> {
        val userId = email?.let { userRepository.findByEmailIgnoreCase(normalizeEmail(it))?.id }
        return exerciseRepository
            .findEquipment(
                userId, namePattern(query), primaryMuscle?.trim().orEmpty(), secondaryMuscle?.trim().orEmpty(),
                source?.name.orEmpty()
            )
            .sorted()
    }

    /** The lowercase name filter for a LIKE, with `\`, `%` and `_` escaped. Empty for no filter. */
    private fun namePattern(query: String?): String =
        query?.trim().orEmpty().lowercase()
            .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

    @Transactional(readOnly = true)
    override fun findMuscles(): List<String> = muscleGroupRepository.findUsedMuscleNames()

    @Transactional
    override fun create(email: String, request: ExerciseRequestDto): ExerciseResponseDto {
        val user = userRepository.requireByEmail(email)
        val exercise = Exercise(name = request.name!!.trim(), owner = user)
        apply(exercise, request)
        return exerciseRepository.save(exercise).toDto()
    }

    @Transactional
    override fun update(email: String, id: Long, request: ExerciseRequestDto): ExerciseResponseDto {
        val exercise = findOwned(email, id)
        apply(exercise, request)
        return exerciseRepository.saveAndFlush(exercise).toDto()
    }

    @Transactional
    override fun delete(email: String, id: Long) {
        val exercise = findOwned(email, id)
        if (exerciseRepository.isUsed(id)) {
            throw ResponseStatusException(
                HttpStatus.CONFLICT,
                "A program or a logged workout uses this exercise. Remove it from them first."
            )
        }
        exerciseRepository.delete(exercise)
    }

    private fun findOwned(email: String, id: Long): Exercise {
        val user = userRepository.requireByEmail(email)
        return exerciseRepository.findByIdAndOwnerId(id, user.id)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found.")
    }

    private fun apply(exercise: Exercise, request: ExerciseRequestDto) {
        exercise.name = request.name!!.trim()
        exercise.primaryMuscles = findMuscles(request.primaryMuscles!!, "primaryMuscles")
        exercise.secondaryMuscles = findMuscles(request.secondaryMuscles, "secondaryMuscles")
        // A muscle is primary or secondary, not both
        request.secondaryMuscles.forEachIndexed { i, name ->
            if (exercise.primaryMuscles.any { it.name.equals(name.trim(), ignoreCase = true) }) {
                throw FieldException(HttpStatus.BAD_REQUEST, "secondaryMuscles[$i]", "This muscle is already a primary muscle.")
            }
        }
        exercise.category = request.category
        exercise.level = request.level
        exercise.equipment = request.equipment
        exercise.force = request.force
        exercise.mechanic = request.mechanic
        exercise.instructions = request.instructions?.trim()?.ifEmpty { null }
    }

    /** Only existing muscle groups: a custom exercise cannot add new ones to the shared list. */
    private fun findMuscles(names: List<String>, path: String): MutableSet<MuscleGroup> =
        names.mapIndexed { i, name ->
            muscleGroupRepository.findFirstByNameIgnoreCase(name.trim())
                ?: throw FieldException(HttpStatus.BAD_REQUEST, "$path[$i]", "This muscle does not exist.")
        }.toMutableSet()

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
        instructions = instructions,
        custom = owner != null
    )
}
