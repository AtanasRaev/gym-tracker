package com.gymtracker.backend.web.dto.setting

import com.gymtracker.backend.database.model.enums.SettingUnit
import jakarta.validation.Valid
import jakarta.validation.constraints.DecimalMin
import jakarta.validation.constraints.Digits
import jakarta.validation.constraints.NotBlank
import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Size
import java.math.BigDecimal

/** All settings of the user for one exercise. PUT replaces them. The list order sets the positions. */
data class ExerciseSettingsRequestDto(
    @field:Valid
    @field:Size(max = 10, message = "An exercise can have at most 10 settings")
    val settings: List<ExerciseSettingRequestDto> = emptyList()
)

data class ExerciseSettingRequestDto(
    @field:NotBlank(message = "Name cannot be empty")
    @field:Size(max = 100, message = "Name must be at most 100 characters")
    val name: String?,

    @field:NotNull(message = "Enter a value")
    @field:DecimalMin(value = "0", message = "Value cannot be negative")
    @field:Digits(integer = 4, fraction = 1, message = "Value must be at most 9999.9, with 1 decimal")
    val value: BigDecimal?,

    @field:NotNull(message = "Choose a unit")
    val unit: SettingUnit?
)

data class ExerciseSettingResponseDto(
    val id: Long,
    val name: String,
    val value: BigDecimal,
    val unit: SettingUnit,
    val position: Int
)
