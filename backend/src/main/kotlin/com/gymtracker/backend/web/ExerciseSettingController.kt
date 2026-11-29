package com.gymtracker.backend.web

import com.gymtracker.backend.service.ExerciseSettingService
import com.gymtracker.backend.web.dto.setting.ExerciseSettingResponseDto
import com.gymtracker.backend.web.dto.setting.ExerciseSettingsRequestDto
import jakarta.validation.Valid
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/** Machine settings of the logged-in user for one exercise. */
@RestController
@RequestMapping("/api/exercises/{exerciseId}/settings")
class ExerciseSettingController(
    private val settingService: ExerciseSettingService
) {
    @GetMapping
    fun findAll(authentication: Authentication, @PathVariable exerciseId: Long): List<ExerciseSettingResponseDto> =
        settingService.findAll(authentication.name, exerciseId)

    /** Replaces all settings for the exercise. Send an empty list to remove them. */
    @PutMapping
    fun replace(
        authentication: Authentication,
        @PathVariable exerciseId: Long,
        @Valid @RequestBody request: ExerciseSettingsRequestDto
    ): List<ExerciseSettingResponseDto> = settingService.replace(authentication.name, exerciseId, request)
}
