package com.gymtracker.backend.database.model

import jakarta.persistence.*

/** One workout of a program, for example "Push A". The program does them in position order. */
@Entity
@Table(name = "program_workouts")
class ProgramWorkout(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "program_id", nullable = false)
    var program: TrainingProgram,

    @Column(nullable = false)
    var name: String,

    @Column(nullable = false)
    var position: Int,

    @OneToMany(mappedBy = "workout", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var exercises: MutableList<ProgramExercise> = mutableListOf()
)
