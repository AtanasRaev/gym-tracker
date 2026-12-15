package com.gymtracker.backend.service

import com.gymtracker.backend.web.dto.setting.ExerciseSettingRequestDto
import com.gymtracker.backend.web.dto.team.SharedExercise
import com.gymtracker.backend.web.dto.team.SharedExerciseInfo
import com.gymtracker.backend.web.dto.team.SharedSet
import com.gymtracker.backend.web.dto.team.SharedWorkout
import com.gymtracker.backend.web.dto.team.SuggestedSet
import com.gymtracker.backend.web.dto.team.SuggestedSetField
import com.gymtracker.backend.web.dto.team.TrainingChange
import com.gymtracker.backend.web.dto.team.TrainingChangeField.*
import com.gymtracker.backend.web.dto.team.TrainingSnapshot
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import org.springframework.web.server.ResponseStatusException

@Component
class TrainingChanges {
    fun changedSetFields(plan: TrainingSnapshot, change: TrainingChange, session: Boolean): Set<SuggestedSetField> {
        if (change.field != SET) return emptySet()
        val original = plan.workouts.find { it.id == change.workoutId }?.exercises?.entries()
            ?.find { it.id == change.exerciseEntryId }?.sets?.find { it.id == change.setId } ?: missing()
        val updated = newSet(change.set, session)
        return buildSet {
            if ((original.reps ?: original.targetReps) != (updated.reps ?: updated.targetReps)) add(SuggestedSetField.REPS)
            if (original.kg?.stripTrailingZeros() != updated.kg?.stripTrailingZeros()) add(SuggestedSetField.WEIGHT)
            if (original.dropSet != updated.dropSet) add(SuggestedSetField.DROP_SET)
        }
    }

    fun apply(
        plan: TrainingSnapshot, change: TrainingChange, session: Boolean, addedExercise: SharedExerciseInfo?,
        setFields: Set<SuggestedSetField>
    ): Edit {
        val text = change.text?.trim()?.ifEmpty { null }
        when (change.field) {
            TITLE -> {
                val name = requireName(text)
                return Edit(plan.copy(name = name), "Name", plan.name, name)
            }
            DETAILS -> return Edit(plan.copy(description = text), "Notes", plan.description.orEmpty(), text.orEmpty())
            ADD_WORKOUT -> {
                val name = requireName(text)
                if (session || plan.workouts.size >= 14) invalid("This program cannot contain another workout.")
                val workout = SharedWorkout(0, name, emptyList())
                return Edit(plan.copy(workouts = plan.workouts + workout), "Add workout", "", name)
            }
            else -> Unit
        }
        val workout = plan.workouts.find { it.id == change.workoutId } ?: missing()
        fun editWorkout(updated: SharedWorkout, subject: String, before: String, after: String): Edit =
            Edit(plan.copy(workouts = plan.workouts.map { if (it.id == workout.id) updated else it }), subject, before, after)

        when (change.field) {
            WORKOUT_NAME -> {
                val name = requireName(text)
                return editWorkout(workout.copy(name = name), "Workout name", workout.name, name)
            }
            REMOVE_WORKOUT -> {
                if (session) invalid("A logged workout must keep its workout.")
                return Edit(plan.copy(workouts = plan.workouts - workout), "Remove workout", workout.name, "")
            }
            ADD_EXERCISE -> {
                val exerciseId = change.exerciseId ?: invalid("Select an exercise.")
                val info = addedExercise ?: invalid("Select an exercise.")
                if (workout.exercises.size >= 30) invalid("This workout already has 30 exercises.")
                val exercise = SharedExercise(
                    0, exerciseId, null, null, false,
                    List(3) { SharedSet(0, null, kg = null, dropSet = false) }
                )
                val edited = editWorkout(workout.copy(exercises = workout.exercises + exercise), "Add exercise to ${workout.name}", "", info.name)
                return edited.copy(snapshot = edited.snapshot.copy(exercises = edited.snapshot.exercises + (exerciseId to info)))
            }
            else -> Unit
        }
        val entry = workout.exercises.entries().find { it.id == change.exerciseEntryId } ?: missing()
        val name = plan.exercises.getValue(entry.exerciseId).name
        if (change.field == REMOVE_EXERCISE) {
            val entries = workout.exercises.removeEntry(entry.id)
            return editWorkout(workout.copy(exercises = entries), "Remove exercise from ${workout.name}", name, "")
        }
        if (change.field == SUPERSET && (entry !in workout.exercises || entry == workout.exercises.last())) {
            invalid("Select an exercise followed by another exercise in this workout.")
        }
        val edit = changeEntry(entry, change, session, setFields)
        val entries = workout.exercises.map { main ->
            if (main.id == entry.id) edit.exercise
            else main.copy(alternates = main.alternates.map { if (it.id == entry.id) edit.exercise else it })
        }
        return editWorkout(workout.copy(exercises = entries), "$name · ${edit.subject}", edit.before, edit.after)
    }

    fun settings(
        current: List<ExerciseSettingRequestDto>, change: TrainingChange
    ): SettingsEdit {
        val setting = change.setting?.let { it.copy(name = it.name?.trim()) }
        val name = (setting?.name ?: change.text)?.trim()?.takeIf { it.isNotEmpty() && it.length <= 100 }
            ?: invalid("Enter a setting name with 100 characters or fewer.")
        val old = current.find { it.name.equals(name, ignoreCase = true) }
        if (change.field == REMOVE_SETTING) {
            if (old == null) missing()
            return SettingsEdit(current - old, name, old.label(), "")
        }
        if (setting == null || setting.value == null || setting.unit == null) invalid("Enter a value and select a unit.")
        if (old == null && current.size >= 10) invalid("This exercise already has 10 settings.")
        val updated = if (old == null) current + setting else current.map { if (it == old) setting else it }
        return SettingsEdit(updated, name, old?.label().orEmpty(), setting.label())
    }

    private fun changeEntry(
        entry: SharedExercise, change: TrainingChange, session: Boolean, setFields: Set<SuggestedSetField>
    ): ExerciseEdit {
        val set = entry.sets.find { it.id == change.setId }
        return when (change.field) {
            REST -> ExerciseEdit(entry.copy(restSeconds = change.restSeconds), "Rest", entry.restSeconds.seconds(), change.restSeconds.seconds())
            EXERCISE_NOTES -> {
                if (session) invalid("Use workout notes for a logged workout.")
                val notes = change.text?.trim()?.ifEmpty { null }
                ExerciseEdit(entry.copy(notes = notes), "Notes", entry.notes.orEmpty(), notes.orEmpty())
            }
            SUPERSET -> {
                val linked = change.supersetNext ?: invalid("Select whether to link the exercises.")
                ExerciseEdit(entry.copy(supersetNext = linked), "Superset", entry.supersetNext.linked(), linked.linked())
            }
            SET -> {
                if (set == null) missing()
                val proposed = newSet(change.set, session)
                val updated = set.copy(
                    reps = if (SuggestedSetField.REPS in setFields && session) proposed.reps else set.reps,
                    targetReps = if (SuggestedSetField.REPS in setFields && !session) proposed.targetReps else set.targetReps,
                    kg = if (SuggestedSetField.WEIGHT in setFields) proposed.kg else set.kg,
                    dropSet = if (SuggestedSetField.DROP_SET in setFields) proposed.dropSet else set.dropSet
                )
                if (set == entry.sets.first() && updated.dropSet) invalid("The first set cannot be a drop set.")
                if (set.completed && (updated.reps == null || updated.kg == null)) {
                    invalid("A completed set needs reps and weight.")
                }
                ExerciseEdit(entry.copy(sets = entry.sets.map { if (it.id == set.id) updated else it }), "Set", set.label(), updated.label())
            }
            ADD_SET -> {
                if (entry.sets.size >= if (session) 30 else 20) invalid("This exercise has the maximum number of sets.")
                val proposed = newSet(change.set, session)
                if (entry.sets.isEmpty() && proposed.dropSet) invalid("The first set cannot be a drop set.")
                ExerciseEdit(entry.copy(sets = entry.sets + proposed), "Add set", "", proposed.label())
            }
            REMOVE_SET -> {
                if (set == null) missing()
                ExerciseEdit(entry.copy(sets = entry.sets - set), "Remove set", set.label(), "")
            }
            else -> invalid("Choose a change for this exercise.")
        }
    }

    private fun newSet(input: SuggestedSet?, session: Boolean): SharedSet {
        if (input == null || (!session && input.reps == 0)) invalid("Enter valid set values.")
        return SharedSet(
            id = 0, targetReps = input.reps.takeUnless { session },
            reps = input.reps.takeIf { session }, kg = input.kg, dropSet = input.dropSet
        )
    }

    private fun requireName(text: String?): String =
        text?.takeIf { it.length <= 255 } ?: invalid("Enter a name with 255 characters or fewer.")

    private fun List<SharedExercise>.removeEntry(id: Long): List<SharedExercise> = mapIndexedNotNull { index, exercise ->
        if (exercise.id == id) return@mapIndexedNotNull null
        exercise.copy(
            supersetNext = exercise.supersetNext && getOrNull(index + 1)?.id != id,
            alternates = exercise.alternates.filterNot { it.id == id }
        )
    }

    private fun SharedSet.label() = buildList {
        (reps ?: targetReps)?.let { add("$it reps") }
        kg?.let { add("${it.stripTrailingZeros().toPlainString()} kg") }
        if (dropSet) add("Drop set")
    }.joinToString(" · ").ifEmpty { "Set" }

    private fun ExerciseSettingRequestDto.label() =
        "${value?.stripTrailingZeros()?.toPlainString()} ${if (unit?.name == "DEGREES") "degrees" else "position"}"

    private fun Int?.seconds() = if (this == null) "" else "$this sec"
    private fun Boolean.linked() = if (this) "Linked" else "Unlinked"

    private fun invalid(message: String): Nothing = throw ResponseStatusException(HttpStatus.BAD_REQUEST, message)
    private fun missing(): Nothing = throw ResponseStatusException(HttpStatus.CONFLICT, "This item is missing from the training.")

    data class Edit(val snapshot: TrainingSnapshot, val subject: String, val before: String, val after: String)
    data class SettingsEdit(val settings: List<ExerciseSettingRequestDto>, val subject: String, val before: String, val after: String)
    private data class ExerciseEdit(val exercise: SharedExercise, val subject: String, val before: String, val after: String)
}

internal fun List<SharedExercise>.entries() = flatMap { listOf(it) + it.alternates }
