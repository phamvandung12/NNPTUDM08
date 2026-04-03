var express = require('express');
var router = express.Router();
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const mongoose = require('mongoose');

let { checkLogin } = require('../utils/authHandler');
let messageSchema = require('../schemas/messages');
let userSchema = require('../schemas/users');

const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '');
        const base = path.basename(file.originalname || 'file', ext).replace(/[^a-zA-Z0-9-_]/g, '');
        cb(null, `${base || 'file'}-${Date.now()}${ext}`);
    }
});

const upload = multer({ storage });

const userProjection = 'username fullName avatarUrl';

router.get('/', checkLogin, async function (req, res, next) {
    try {
        const currentUserId = new mongoose.Types.ObjectId(req.user._id);

        const lastMessages = await messageSchema.aggregate([
            {
                $match: {
                    $or: [{ from: currentUserId }, { to: currentUserId }]
                }
            },
            { $sort: { createdAt: -1 } },
            {
                $addFields: {
                    partner: {
                        $cond: [{ $eq: ['$from', currentUserId] }, '$to', '$from']
                    }
                }
            },
            {
                $group: {
                    _id: '$partner',
                    message: { $first: '$$ROOT' }
                }
            },
            { $replaceRoot: { newRoot: '$message' } },
            { $sort: { createdAt: -1 } }
        ]);

        const populated = await messageSchema.populate(lastMessages, [
            { path: 'from', select: userProjection },
            { path: 'to', select: userProjection }
        ]);

        res.send(populated);
    } catch (error) {
        next(error);
    }
});

router.get('/:userID', checkLogin, async function (req, res, next) {
    try {
        const currentUserId = req.user._id;
        const { userID } = req.params;

        if (!mongoose.Types.ObjectId.isValid(userID)) {
            return res.status(400).send({ message: 'userID khong hop le' });
        }

        const messages = await messageSchema
            .find({
                $or: [
                    { from: currentUserId, to: userID },
                    { from: userID, to: currentUserId }
                ]
            })
            .sort({ createdAt: 1 })
            .populate('from', userProjection)
            .populate('to', userProjection);

        res.send(messages);
    } catch (error) {
        next(error);
    }
});

router.post('/:userID', checkLogin, upload.single('file'), async function (req, res, next) {
    try {
        const from = req.user._id;
        const { userID } = req.params;

        if (!mongoose.Types.ObjectId.isValid(userID)) {
            return res.status(400).send({ message: 'userID khong hop le' });
        }

        const toUser = await userSchema.findById(userID);
        if (!toUser) {
            return res.status(404).send({ message: 'khong tim thay user nhan tin' });
        }

        let messageContent;
        if (req.file) {
            const relativePath = path.join('uploads', req.file.filename).replace(/\\/g, '/');
            messageContent = {
                type: 'file',
                text: relativePath
            };
        } else {
            const text = (req.body.text || '').trim();
            if (!text) {
                return res.status(400).send({ message: 'noi dung tin nhan khong duoc de trong' });
            }
            messageContent = {
                type: 'text',
                text
            };
        }

        const message = await messageSchema.create({
            from,
            to: userID,
            messageContent
        });

        const populated = await messageSchema.populate(message, [
            { path: 'from', select: userProjection },
            { path: 'to', select: userProjection }
        ]);

        res.status(201).send(populated);
    } catch (error) {
        next(error);
    }
});

module.exports = router;
