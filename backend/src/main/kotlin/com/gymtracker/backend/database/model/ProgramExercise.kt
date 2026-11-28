package com.gymtracker.backend.database.model

import jakarta.persistence.*

@Entity
@Table(name = "program_exercises")
class ProgramExercise(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "program_workout_id", nullable = false)
    var workout: ProgramWorkout,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    var exercise: Exercise,

    @Column(nullable = false)
    var position: Int,

    @Column(name = "rest_seconds")
    var restSeconds: Int? = null,

    @Column(columnDefinition = "TEXT")
    var notes: String? = null,

    @OneToMany(mappedBy = "programExercise", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var sets: MutableList<ProgramSet> = mutableListOf()
)
