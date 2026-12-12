// middlewares/validate.js
import { validationResult } from 'express-validator'
import { StatusCodes } from 'http-status-codes'

/**
 * Le middleware validate sert à vérifier le résultat de express-validator (validationResult(req)).
 * Or, sur la route /refresh, Il n'y a aucun validateur (body(...), cookie(...), param(...), etc.) avant validate.
 * Donc validationResult(req) sera toujours vide
 * @param {*} req
 * @param {*} res
 * @param {*} next
 * @returns
 */
export const validate = (req, res, next) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) {
    const list = errors.array().map((err) => ({
      field: err.path,
      message: err.msg,
    }))

    if (process.env.NODE_ENV !== 'production') {
      /**
       * ❌ Validation errors: [{"field":"email","message":"Les adresses email jetables ne sont pas autorisées"}]
        POST /api/v1/auth/register 400 174 - 19.253 ms
       */
      console.log('❌ Validation errors:', JSON.stringify(list))
    }

    return res.status(StatusCodes.BAD_REQUEST).json({
      success: false,

      message: list[0].message, // compat front
      errors: list, // erreurs champ par champ
    })
  }
  next()
}
