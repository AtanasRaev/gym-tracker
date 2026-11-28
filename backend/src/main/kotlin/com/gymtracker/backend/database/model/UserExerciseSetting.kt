package com.gymtracker.backend.database.model

import com.gymtracker.backend.database.model.enums.SettingUnit
import jakarta.persistence.*
import java.math.BigDecimal

/**
 * One machine setting that a user saves for an exercise, for example
 * "Seat 5 (position)" or "Backrest 30 (degrees)". The app shows it in every
 * program and session that has the exercise.
 */
@Entity
@Table(name = "user_exercise_settings")
class UserExerciseSetting(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    var user: UserEntity,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    var exercise: Exercise,

    @Column(nullable = false, length = 100)
    var name: String,

    @Column(nullable = false, precision = 6, scale = 1)
    var value: BigDecimal,

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    var unit: SettingUnit,

    @Column(nullable = false)
    var position: Int
)
