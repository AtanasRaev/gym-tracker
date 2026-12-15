package com.gymtracker.backend.web.dto.team

import com.gymtracker.backend.web.dto.setting.ExerciseSettingRequestDto
import jakarta.validation.Valid
import jakarta.validation.constraints.DecimalMin
import jakarta.validation.constraints.Digits
import jakarta.validation.constraints.Max
import jakarta.validation.constraints.Min
import jakarta.validation.constraints.Size
import java.math.BigDecimal
import java.time.OffsetDateTime
import java.util.UUID

enum class TrainingChangeField {
    TITLE, DETAILS, WORKOUT_NAME, REST, EXERCISE_NOTES, SUPERSET, SET, ADD_SET, REMOVE_SET,
    SETTING, REMOVE_SETTING, ADD_WORKOUT, REMOVE_WORKOUT, ADD_EXERCISE, REMOVE_EXERCISE
}

enum class SuggestedSetField { REPS, WEIGHT, DROP_SET }

data class SuggestedSet(
    @field:Min(0) @field:Max(1000)
    val reps: Int? = null,
    @field:DecimalMin("0") @field:Digits(integer = 4, fraction = 2)
    val kg: BigDecimal? = null,
    val dropSet: Boolean = false
)

data class TrainingChange(
    val field: TrainingChangeField,
    val workoutId: Long? = null,
    val exerciseEntryId: Long? = null,
    val setId: Long? = null,
    val exerciseId: Long? = null,
    @field:Size(max = 2000)
    val text: String? = null,
    @field:Min(0) @field:Max(3600)
    val restSeconds: Int? = null,
    val supersetNext: Boolean? = null,
    @field:Valid
    val set: SuggestedSet? = null,
    @field:Valid
    val setting: ExerciseSettingRequestDto? = null
)

data class CreateTeamSuggestionRequest(
    @field:Valid
    val change: TrainingChange,
    @field:Size(max = 500)
    val reason: String? = null
)

data class SuggestionContent(
    val change: TrainingChange,
    val subject: String,
    val before: String,
    val after: String,
    val reason: String?,
    val addedExercise: SharedExerciseInfo? = null,
    val setFields: Set<SuggestedSetField> = emptySet()
)

data class TeamSuggestion(
    val id: UUID,
    val author: String,
    val createdAt: OffsetDateTime,
    val subject: String,
    val before: String,
    val after: String,
    val reason: String?,
    val applied: Boolean
)

data class SuggestionReview(
    val before: String,
    val after: String,
    val token: String,
    val copy: TrainingCopy? = null
)

data class ApplySuggestionRequest(val token: String)
