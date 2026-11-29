package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingsRequestDto

/** Machine settings of one user for one exercise. */
interface ExerciseSettingService {
    fun findAll(email: String, exerciseId: Long): List<ExerciseSettingResponseDto>

    fun replace(email: String, exerciseId: Long, request: ExerciseSettingsRequestDto): List<ExerciseSettingResponseDto>
}
