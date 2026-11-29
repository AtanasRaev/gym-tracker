package com.gymtracker.backend.service.impl

import com.gymtracker.backend.database.model.Exercise
import com.gymtracker.backend.database.model.UserExerciseSetting
import com.gymtracker.backend.database.repository.ExerciseRepository
import com.gymtracker.backend.database.repository.UserEntityRepository
import com.gymtracker.backend.database.repository.UserExerciseSettingRepository
import com.gymtracker.backend.exception.FieldException
import com.gymtracker.backend.service.ExerciseSettingService
import com.gymtracker.backend.service.requireByEmail
import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingsRequestDto
import java.util.UUID
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.web.server.ResponseStatusException

@Service
class ExerciseSettingServiceImpl(
    private val settingRepository: UserExerciseSettingRepository,
    private val userRepository: UserEntityRepository,
    private val exerciseRepository: ExerciseRepository
) : ExerciseSettingService {

    @Transactional(readOnly = true)
    override fun findAll(email: String, exerciseId: Long): List<ExerciseSettingResponseDto> {
        val user = userRepository.requireByEmail(email)
        requireExercise(exerciseId, user.id)
        return settingRepository.findAllByUserIdAndExerciseIdOrderByPosition(user.id, exerciseId).map { it.toDto() }
    }

    @Transactional
    override fun replace(
        email: String,
        exerciseId: Long,
        request: ExerciseSettingsRequestDto
    ): List<ExerciseSettingResponseDto> {
        val user = userRepository.requireByEmail(email)
        requireExercise(exerciseId, user.id)

        val names = mutableSetOf<String>()
        request.settings.forEachIndexed { i, s ->
            if (!names.add(s.name!!.trim().lowercase())) {
                throw FieldException(
                    HttpStatus.BAD_REQUEST, "settings[$i].name", "You already have a setting with this name."
                )
            }
        }

        settingRepository.deleteAllForUserAndExercise(user.id, exerciseId)
        // The delete clears the persistence context, so get the references after it
        val owner = userRepository.getReferenceById(user.id)
        val exercise = exerciseRepository.getReferenceById(exerciseId)
        val saved = settingRepository.saveAll(
            request.settings.mapIndexed { i, s ->
                UserExerciseSetting(
                    user = owner,
                    exercise = exercise,
                    name = s.name!!.trim(),
                    value = s.value!!,
                    unit = s.unit!!,
                    position = i
                )
            }
        )
        return saved.map { it.toDto() }
    }

    /** Another user's custom exercise gives 404, the same as an exercise that does not exist. */
    private fun requireExercise(exerciseId: Long, userId: UUID): Exercise =
        exerciseRepository.findVisible(exerciseId, userId)
            ?: throw ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found.")

    private fun UserExerciseSetting.toDto() = ExerciseSettingResponseDto(
        id = id!!,
        name = name,
        value = value,
        unit = unit,
        position = position
    )
}
