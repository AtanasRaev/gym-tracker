package com.gymtracker.backend.database.model

import jakarta.persistence.*

/**
 * One exercise slot of a workout (variant A), or an alternate of a slot (B or C).
 * A slot has [workout] set. An alternate has [parent] set and position 1 (B) or 2 (C).
 */
@Entity
@Table(name = "program_exercises")
class ProgramExercise(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "program_workout_id")
    var workout: ProgramWorkout? = null,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "parent_id")
    var parent: ProgramExercise? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    var exercise: Exercise,

    @Column(nullable = false)
    var position: Int,

    var supersetNext: Boolean = false,

    @Column(name = "rest_seconds")
    var restSeconds: Int? = null,

    @Column(columnDefinition = "TEXT")
    var notes: String? = null,

    @OneToMany(mappedBy = "programExercise", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var sets: MutableList<ProgramSet> = mutableListOf(),

    @OneToMany(mappedBy = "parent", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var alternates: MutableList<ProgramExercise> = mutableListOf()
) {
    /** The slot's variants in rotation order: A, then the alternates. */
    val variants: List<ProgramExercise> get() = listOf(this) + alternates
}
